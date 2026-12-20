// FreshBooks list endpoints. This module only sees a GET function, never OAuth credentials.
// Each row contains an export key, a label, an OAuth resource, a path and optional overrides.
const definitions = [
  ['clients', 'Clients', 'clients', 'users/clients'],
  ['invoices', 'Invoices', 'invoices', 'invoices/invoices', { include: ['lines'] }],
  ['estimates', 'Estimates', 'estimates', 'estimates/estimates', { include: ['lines'] }],
  ['payments', 'Payments', 'payments', 'payments/payments'],
  ['expenses', 'Expenses', 'expenses', 'expenses/expenses', { include: ['category'] }],
  ['expenseCategories', 'Expense categories', 'expenses', 'expenses/categories'],
  ['items', 'Items', 'billable_items', 'items/items'],
  ['taxes', 'Taxes', 'taxes', 'taxes/taxes'],
  ['projects', 'Projects', 'projects', 'projects', { service: 'projects' }],
  ['services', 'Services', 'billable_items', 'services', { service: 'comments' }],
  ['timeEntries', 'Time entries', 'time_entries', 'time_entries', { service: 'timetracking' }],
  ['bills', 'Bills', 'bills', 'bills/bills'],
  ['billPayments', 'Bill payments', 'bill_payments', 'bill_payments/bill_payments'],
  ['billVendors', 'Vendors', 'bill_vendors', 'bill_vendors/bill_vendors', { aliases: ['vendors'] }],
  // The Credits reference lists clients:read. The webhook catalog lists credit_notes:read.
  [
    'creditNotes',
    'Credit notes',
    'credit_notes',
    'credit_notes/credit_notes',
    { extra: ['user:clients:read'] },
  ],
  [
    'otherIncomes',
    'Other income',
    'other_income',
    'other_incomes/other_incomes',
    { aliases: ['other_income'] },
  ],
  [
    'invoiceProfiles',
    'Recurring invoices',
    'invoices',
    'invoice_profiles/invoice_profiles',
    {
      include: ['lines', 'next_issue_date'],
    },
  ],
];

const endpoints = new Map(
  definitions.map(([id, label, resource, path, options]) => [
    id,
    { id, label, path, scope: 'user:' + resource + ':read', ...options },
  ]),
);

export const RESOURCES = Object.freeze(
  Array.from(endpoints.values(), ({ id, label, scope }) => Object.freeze({ id, label, scope })),
);

function selected(resourceIds) {
  if (!Array.isArray(resourceIds) && !(resourceIds instanceof Set)) {
    throw new Error('Choose one or more FreshBooks record types.');
  }
  return Array.from(new Set(resourceIds), (id) => {
    if (!endpoints.has(id)) throw new Error('Unknown FreshBooks record type.');
    return endpoints.get(id);
  });
}

export function scopesFor(resourceIds) {
  const resources = selected(resourceIds);
  const scopes = new Set(['user:profile:read']);
  if (resources.some((resource) => !resource.service)) scopes.add('user:account:read');
  for (const { scope, extra } of resources) {
    scopes.add(scope);
    for (const permission of extra ?? []) scopes.add(permission);
  }
  return [...scopes];
}

export const SCOPES = Object.freeze(scopesFor([...endpoints.keys()]));

const PROFILE = { id: 'profile', label: 'Business list', scope: 'user:profile:read' };
const PER_PAGE = 100; // https://www.freshbooks.com/api/parameters
const MAX_PAGES = 10_000;
// Older lists sometimes omit id. Never fall back to a foreign key such as
// invoiceid on a payment, where several distinct records can share it.
const LEGACY_IDS = {
  clients: 'userid',
  invoices: 'invoiceid',
  estimates: 'estimateid',
  payments: 'logid',
  expenses: 'expenseid',
  expenseCategories: 'categoryid',
  items: 'itemid',
  taxes: 'taxid',
  bills: 'billid',
  billVendors: 'vendorid',
  creditNotes: 'creditid',
  otherIncomes: 'incomeid',
  invoiceProfiles: 'profileid',
};
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value) => (typeof value === 'string' ? value.trim() || null : null);

function identifier(value) {
  if (Number.isSafeInteger(value) && value >= 0) return String(value);
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) ? value : null;
}

function problem(resource, explanation, status) {
  return Object.assign(new Error(resource.label + ' — ' + explanation), {
    resourceId: resource.id,
    status,
  });
}

function unavailable(resource, status) {
  // Error bodies and exception messages can contain credentials or accounting data.
  let message = 'FreshBooks could not complete this request. Please try again.';
  if (status === 0) message = 'Could not reach FreshBooks. Check your connection and try again.';
  if (status === 401) message = 'Your access expired. Reconnect to FreshBooks.';
  if (status === 403)
    message =
      'Check your business permissions and enable the Read scope ' +
      [resource.scope, ...(resource.extra ?? [])].join(' and ') +
      ' in FreshBooks, then reconnect.';
  if (status === 404 && resource !== PROFILE) {
    message = 'Unavailable for this business. Deselect this record type and try again.';
  }
  if (status === 429) message = 'FreshBooks is limiting requests. Please wait and try again.';
  return problem(resource, message, status);
}

function cancelled() {
  return new DOMException('Export cancelled.', 'AbortError');
}

function check(signal) {
  if (signal?.aborted) throw cancelled();
}

function wait(ms, signal) {
  check(signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(cancelled());
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

async function read(request, resource, path, signal) {
  for (let attempt = 1; ; attempt++) {
    check(signal);
    try {
      const response = await request(path, { signal });
      check(signal);
      return response;
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw cancelled();
      const status = Number.isInteger(error?.status) ? error.status : undefined;
      const transient = [0, 408, 429].includes(status) || (status >= 500 && status <= 599);
      // A cross-origin response may not expose Retry-After to the browser.
      const delay = error?.retryAfterMs ?? (status === 429 ? 2000 : 500) * 2 ** (attempt - 1);
      if (!transient || attempt >= 3 || !Number.isFinite(delay) || delay < 0 || delay > 30_000) {
        throw unavailable(resource, status);
      }
      await wait(delay, signal);
    }
  }
}

function unpack(resource, raw) {
  const envelope = raw?.response ?? raw;
  const result = envelope?.result ?? envelope;
  for (const body of [raw, envelope, result]) {
    if (!isObject(body) || body.error || (body.errors && body.errors.length !== 0)) {
      throw unavailable(resource);
    }
  }
  return result;
}

/** Return just the membership fields needed to choose and export one business. */
export async function listBusinesses(request, { signal } = {}) {
  const raw = await read(request, PROFILE, '/auth/api/v1/users/me', signal);
  const memberships = unpack(PROFILE, raw).business_memberships;
  if (!Array.isArray(memberships)) throw unavailable(PROFILE);
  const businesses = [];
  for (const membership of memberships) {
    if (!isObject(membership)) continue;
    const business = membership.business === undefined ? membership : membership.business;
    if (!isObject(business)) continue;
    const businessId = identifier(business.business_id ?? business.businessid ?? business.id);
    if (!businessId) continue;
    businesses.push({
      businessId,
      accountId: identifier(business.account_id ?? membership.account_id),
      name: nonempty(business.name) ?? 'Business ' + businessId,
      role: nonempty(membership.role),
      baseCurrency: nonempty(business.base_currency_code ?? business.currency_code),
      businessUuid: identifier(business.business_uuid ?? business.uuid),
    });
  }
  if (memberships.length && !businesses.length) throw unavailable(PROFILE);
  return businesses;
}

function route(resource, business) {
  const { service, path } = resource;
  const id = identifier(service ? business?.businessId : business?.accountId);
  if (!id)
    throw problem(
      resource,
      'The selected business has no usable ' +
        (service ? 'business' : 'account') +
        ' ID. Choose another business or record type.',
    );
  return (service ? '/' + service + '/business/' : '/accounting/account/') + id + '/' + path;
}

function invalidPage(resource) {
  return problem(
    resource,
    'FreshBooks returned incomplete or inconsistent pages. Please retry the export.',
  );
}

function pageLimit(resource) {
  return problem(resource, 'This record type exceeds the browser export limit of 10,000 pages.');
}

function count(resource, value) {
  if (value === undefined || value === null) return null;
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || number < 0) throw invalidPage(resource);
  return number;
}

function parsePage(resource, raw) {
  const body = unpack(resource, raw);
  const keys = [resource.path.split('/').pop(), resource.id, ...(resource.aliases ?? [])];
  const rows = keys.map((key) => body[key]).find(Array.isArray);
  if (!rows || !rows.every(isObject)) throw invalidPage(resource);
  const meta = body.meta ?? (isObject(body.pages) ? body.pages : body);
  if (!isObject(meta)) throw invalidPage(resource);
  const page = count(resource, meta.page);
  const total = count(resource, meta.total);
  const size = count(resource, meta.per_page ?? meta.size);
  let pages = count(resource, meta.pages);
  if (pages === null && total !== null && size) pages = Math.ceil(total / size);
  if (rows.length && (pages === 0 || size === 0)) throw invalidPage(resource);
  if (pages !== null && total && size && pages !== Math.ceil(total / size))
    throw invalidPage(resource);
  return { rows, page, pages, total, size };
}

async function collect(request, resource, path, signal, report) {
  const output = [];
  const seen = new Set();
  let expected = null;
  let pages = null;
  let offset = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const params = new URLSearchParams({ per_page: String(PER_PAGE) });
    // Projects may label the first page 0. Let the service choose its first page.
    if (resource.id !== 'projects' || page > 1) params.set('page', String(page - offset));
    for (const include of resource.include ?? []) params.append('include[]', include);
    const raw = await read(request, resource, path + '?' + params, signal);
    const batch = parsePage(resource, raw);
    if (page === 1 && batch.page === 0) offset = 1;
    if (batch.page !== null && batch.page !== page - offset) throw invalidPage(resource);
    if (batch.total !== null && expected !== null && batch.total !== expected)
      throw invalidPage(resource);
    if (batch.pages !== null && pages !== null && batch.pages !== pages)
      throw invalidPage(resource);
    expected ??= batch.total;
    pages ??= batch.pages;
    if (pages > MAX_PAGES || expected > MAX_PAGES * PER_PAGE) throw pageLimit(resource);

    // A repeated page or an editing race should never produce a duplicate invoice in a file.
    const legacyId = LEGACY_IDS[resource.id];
    for (const row of batch.rows) {
      const id = identifier(row.id ?? (legacyId && row[legacyId]));
      if (id !== null) {
        if (seen.has(id)) throw invalidPage(resource);
        seen.add(id);
      }
      output.push(row);
    }
    const done =
      pages !== null
        ? page >= pages
        : expected !== null
          ? output.length >= expected
          : batch.rows.length < (batch.size || PER_PAGE);
    if (
      (!batch.rows.length && (!done || (pages !== null && page > 1))) ||
      (expected !== null && (output.length > expected || (done && output.length !== expected)))
    ) {
      throw invalidPage(resource);
    }
    report({ page, pages: pages || (done ? page : null), count: output.length });
    check(signal);
    if (done) return output;
  }
  throw pageLimit(resource);
}

/**
 * Fetch the selected record types serially. Return only complete arrays of source records.
 * request(path, {signal}) resolves to decoded JSON or rejects with {status, retryAfterMs?}.
 * onProgress receives one event per accepted page, with a 1-based resource index.
 */
export async function exportRecords(request, business, resourceIds, { signal, onProgress } = {}) {
  check(signal);
  const resources = selected(resourceIds);
  if (!resources.length) throw new Error('Choose one or more FreshBooks record types.');
  const paths = resources.map((resource) => route(resource, business));
  const result = {};
  for (const [index, resource] of resources.entries()) {
    const { id, label } = resource;
    result[id] = await collect(request, resource, paths[index], signal, (progress) => {
      onProgress?.({ id, label, index: index + 1, total: resources.length, ...progress });
    });
  }
  return result;
}
