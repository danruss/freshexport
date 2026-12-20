import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESOURCES, SCOPES, exportRecords, listBusinesses, scopesFor } from '../src/freshbooks.js';

const business = { businessId: '120', accountId: 'Test_A-01' };
const account = '/accounting/account/Test_A-01/';
const wrap = (result) => ({ response: { result } });
const clients = (request, options) => exportRecords(request, business, ['clients'], options);
const transient = (status) => Object.assign(new Error('private'), { status, retryAfterMs: 0 });

test('read permissions reflect the selection and deduplicate shared scopes', () => {
  assert.deepEqual(scopesFor(['items', 'services', 'items']), [
    'user:profile:read',
    'user:account:read',
    'user:billable_items:read',
  ]);
  assert.deepEqual(scopesFor(new Set(['timeEntries'])), [
    'user:profile:read',
    'user:time_entries:read',
  ]);
  assert.deepEqual(scopesFor(['creditNotes']), [
    'user:profile:read',
    'user:account:read',
    'user:credit_notes:read',
    'user:clients:read',
  ]);
  assert.ok(SCOPES.every((scope) => /^user:[a-z_]+:read$/.test(scope)));
  assert.deepEqual(scopesFor(RESOURCES.map((resource) => resource.id)), SCOPES);
  assert.throws(() => scopesFor(['__proto__']), /Unknown/);
});

test('only business selection fields leave the profile response', async () => {
  const signal = new AbortController().signal;
  const result = await listBusinesses(
    async (path, options) => {
      assert.equal(path, '/auth/api/v1/users/me');
      assert.equal(options.signal, signal);
      return {
        response: {
          id: 99,
          email: 'private',
          business_memberships: [
            {
              id: 5,
              role: 'owner',
              business: {
                id: 120,
                account_id: 'Test_A-01',
                name: 'Test',
                business_uuid: 'uuid-1',
                base_currency_code: 'CAD',
              },
            },
            { id: 1234, business: null },
            { id: 87, business_id: 121, currency_code: 'USD' },
          ],
        },
      };
    },
    { signal },
  );
  assert.deepEqual(result, [
    { ...business, businessUuid: 'uuid-1', name: 'Test', role: 'owner', baseCurrency: 'CAD' },
    {
      accountId: null,
      businessId: '121',
      businessUuid: null,
      name: 'Business 121',
      role: null,
      baseCurrency: 'USD',
    },
  ]);
  assert.deepEqual(await listBusinesses(() => ({ business_memberships: [] })), []);
  for (const value of [
    null,
    [],
    { response: { error: 'private' } },
    { business_memberships: [{}] },
  ]) {
    await assert.rejects(
      listBusinesses(() => value),
      /Business list/,
    );
  }
});

test('validate all record types and business identifiers before starting any requests', async () => {
  let calls = 0;
  const request = () => {
    calls++;
  };
  for (const types of [[], ['clients', 'invalid'], ['profile'], ['__proto__'], 'clients']) {
    await assert.rejects(exportRecords(request, business, types));
  }
  for (const accountId of [null, '.', '..', '%2e', '../private', 'a?other', '#', [], 2.5]) {
    await assert.rejects(
      exportRecords(request, { ...business, accountId }, ['services', 'clients']),
      /account ID/,
    );
  }
  await assert.rejects(
    exportRecords(request, { accountId: 'valid' }, ['clients', 'timeEntries']),
    /business ID/,
  );
  assert.equal(calls, 0);
});

test('every supported list uses the correct FreshBooks route, envelope, include and collection name', async () => {
  const routes = new Map([
    [account + 'users/clients', ['clients']],
    [account + 'invoices/invoices', ['invoices', 'lines']],
    [account + 'estimates/estimates', ['estimates', 'lines']],
    [account + 'payments/payments', ['payments']],
    [account + 'expenses/expenses', ['expenses', 'category']],
    [account + 'expenses/categories', ['categories']],
    [account + 'items/items', ['items']],
    [account + 'taxes/taxes', ['taxes']],
    ['/projects/business/120/projects', ['projects']],
    ['/comments/business/120/services', ['services']],
    ['/timetracking/business/120/time_entries', ['time_entries']],
    [account + 'bills/bills', ['bills']],
    [account + 'bill_payments/bill_payments', ['bill_payments']],
    [account + 'bill_vendors/bill_vendors', ['bill_vendors']],
    [account + 'credit_notes/credit_notes', ['credit_notes']],
    [account + 'other_incomes/other_incomes', ['other_income']],
    [
      account + 'invoice_profiles/invoice_profiles',
      ['invoice_profiles', 'lines', 'next_issue_date'],
    ],
  ]);
  const ids = RESOURCES.map((resource) => resource.id);
  const expectedCalls = new Set(routes.keys());
  const urls = [];
  const record = { id: 90, lines: [{ qty: '1.125', unit_cost: { amount: '1.00', code: 'EUR' } }] };
  const result = await exportRecords(
    (path) => {
      const url = new URL(path, 'https://api.freshbooks.com');
      urls.push(url);
      const key = routes.get(url.pathname)[0];
      const payload = { [key]: [record] };
      return path.startsWith(account) ? wrap(payload) : { ...payload, meta: { page: 1, pages: 1 } };
    },
    business,
    [...ids, 'clients'],
  );
  assert.equal(urls.length, expectedCalls.size);
  for (const url of urls) {
    assert.ok(expectedCalls.delete(url.pathname));
    assert.equal(url.searchParams.get('per_page'), '100');
    assert.deepEqual(url.searchParams.getAll('include[]'), routes.get(url.pathname).slice(1));
  }
  assert.deepEqual(Object.keys(result), ids);
  for (const rows of Object.values(result)) assert.deepEqual(rows, [record]);
});

test('read paginated accounting rows in order and report only public progress', async () => {
  const progress = [];
  const requests = [];
  const result = await exportRecords(
    (path) => {
      requests.push(path);
      if (path.includes('/expenses/')) return wrap({ expenses: [], page: 1, total: 0, pages: 0 });
      const page = new URLSearchParams(path.split('?')[1]).get('page');
      return wrap({ clients: [{ id: page, note: 'private' }], total: '2', per_page: 1, page });
    },
    business,
    ['clients', 'expenses'],
    { onProgress: (event) => progress.push(event) },
  );
  assert.deepEqual(
    result.clients.map((client) => client.id),
    ['1', '2'],
  );
  assert.deepEqual(result.expenses, []);
  assert.equal(requests.length, 3);
  assert.deepEqual(progress, [
    { id: 'clients', label: 'Clients', index: 1, total: 2, page: 1, pages: 2, count: 1 },
    { id: 'clients', label: 'Clients', index: 1, total: 2, page: 2, pages: 2, count: 2 },
    { id: 'expenses', label: 'Expenses', index: 2, total: 2, page: 1, pages: 1, count: 0 },
  ]);
});

test('business services support zero-based Projects and one-based time records', async () => {
  const requests = [];
  const result = await exportRecords(
    (path) => {
      requests.push(path);
      const params = new URLSearchParams(path.split('?')[1]);
      const key = path.includes('/projects/') ? 'projects' : 'time_entries';
      const page = Number(params.get('page'));
      return { [key]: [{ id: page }], meta: { page, total: 2, per_page: 1, pages: 2 } };
    },
    { businessId: '120' },
    ['projects', 'timeEntries'],
  );
  assert.equal(requests.length, 4);
  assert.deepEqual(result, {
    projects: [{ id: 0 }, { id: 1 }],
    timeEntries: [{ id: 1 }, { id: 2 }],
  });
});

test('recognize alternate list names and pagination envelopes', async () => {
  const result = await exportRecords(
    (path) => {
      if (path.includes('/bill_vendors/')) return wrap({ vendors: [{ id: 1 }] });
      if (path.includes('/bill_payments/')) return wrap({ billPayments: [{ id: 2 }] });
      return wrap({ other_incomes: [{ id: 3 }], pages: { page: 1, pages: 1, total: 1 } });
    },
    business,
    ['billVendors', 'billPayments', 'otherIncomes'],
  );
  assert.deepEqual(result, {
    billVendors: [{ id: 1 }],
    billPayments: [{ id: 2 }],
    otherIncomes: [{ id: 3 }],
  });
});

test('full pages without metadata trigger a follow-up request', async () => {
  let calls = 0;
  const full = Array.from({ length: 100 }, (_, index) => ({ id: index }));
  const result = await clients(() => wrap({ clients: ++calls === 1 ? full : [] }));
  assert.equal(calls, 2);
  assert.deepEqual(result.clients, full);
});

test('legacy IDs identify duplicate records without confusing child records for duplicates', async () => {
  const duplicate = [{ invoiceid: 8 }, { invoiceid: '8' }];
  await assert.rejects(
    exportRecords(() => wrap({ invoices: duplicate }), business, ['invoices']),
    /inconsistent/,
  );
  const payments = [
    { logid: 1, invoiceid: 8 },
    { logid: 2, invoiceid: 8 },
  ];
  const paid = await exportRecords(() => wrap({ payments }), business, ['payments']);
  assert.deepEqual(paid.payments, payments);
});

test('excessive page counts stop before downloading the rest of an unusable dataset', async () => {
  let calls = 0;
  await assert.rejects(
    clients(() => {
      calls++;
      return wrap({ clients: [{ id: 1 }], pages: 10001 });
    }),
    /limit/,
  );
  assert.equal(calls, 1);
});

test('bad data, error envelopes and incomplete or repeated pages never yield a partial export', async () => {
  const first = { clients: [{ id: 1 }], page: 1, pages: 2, total: 2 };
  const invalid = [
    [{}],
    [{ clients: [null] }],
    [{ clients: [{}], errors: [{ message: 'private' }] }],
    [{ clients: { id: 1 } }],
    [{ clients: [{ id: 1 }], pages: -1 }],
    [{ clients: [], total: 1, pages: 1 }],
    [{ clients: [], pages: 'unknown' }],
    [{ clients: [], page: 5 }],
    [{ clients: [{ id: 1 }], pages: 0 }],
    [{ clients: [], meta: false }],
    [{ clients: [{ id: 1 }], pages: 1, total: 12, per_page: 10 }],
    [
      { clients: [{ id: 1 }], pages: 2 },
      { clients: [], pages: 2 },
    ],
    [first, first],
    [first, { ...first, page: 2 }],
    [first, { ...first, page: 2, clients: [] }],
    [first, { ...first, page: 2, clients: [{ id: 2 }], total: 3 }],
    [first, { ...first, page: 2, clients: [{ id: 2 }], pages: 3 }],
  ];
  for (const pages of invalid) {
    await assert.rejects(
      clients(() => wrap(pages.shift())),
      (error) => error.resourceId === 'clients' && !error.message.includes('private'),
    );
  }
});

test('rate limits, timeouts, network failures and temporary outages retry at most twice', async () => {
  for (const status of [0, 408, 429, 500, 503]) {
    let calls = 0;
    const result = await clients(() => {
      if (++calls < 3) throw transient(status);
      return wrap({ clients: [] });
    });
    assert.equal(calls, 3);
    assert.deepEqual(result.clients, []);
  }
  let calls = 0;
  await assert.rejects(
    clients(() => {
      calls++;
      throw transient(503);
    }),
    { status: 503 },
  );
  assert.equal(calls, 3);
});

test('permanent failures and long backoff do not retry or expose errors containing private data', async () => {
  for (const status of [400, 401, 403, 404, 429]) {
    let calls = 0;
    const error = Object.assign(transient(status), { retryAfterMs: 31_000 });
    await assert.rejects(
      clients(() => {
        calls++;
        throw error;
      }),
      (result) => {
        assert.equal(result.status, status);
        assert.equal(result.resourceId, 'clients');
        assert.doesNotMatch(result.message, /private/);
        if (status === 403) assert.match(result.message, /user:clients:read/);
        return true;
      },
    );
    assert.equal(calls, 1);
  }
});

test('cancellation stops before a request, during a response, between pages or during backoff', async () => {
  for (const phase of ['before', 'during', 'progress', 'backoff']) {
    const controller = new AbortController();
    const cancel = () => controller.abort('private');
    if (phase === 'before') cancel();
    let calls = 0;
    const request = () => {
      calls++;
      if (phase === 'during') cancel();
      if (phase === 'backoff') {
        setTimeout(cancel, 0);
        throw Object.assign(transient(429), { retryAfterMs: 30_000 });
      }
      return wrap({ clients: [{ id: 1 }], pages: 2 });
    };
    await assert.rejects(
      clients(request, {
        signal: controller.signal,
        onProgress: () => {
          if (phase === 'progress') cancel();
        },
      }),
      { name: 'AbortError', message: 'Export cancelled.' },
    );
    assert.equal(calls, phase === 'before' ? 0 : 1);
  }
});
