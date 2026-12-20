import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport } from '../src/formats.js';

const contact = {
  id: 17,
  organization: 'Québec, LLC',
  fname: 'Alex',
  lname: 'Example',
  p_city: 'Example Town',
  email: 'ap@example.com',
  p_street: '4 Example Lane',
  p_code: '00128',
  mob_phone: '555 0100',
};
const line = {
  name: 'Consulting',
  description: 'Work, "notes"\nSecond line',
  qty: '3',
  unit_cost: { amount: '0.10', code: 'USD' },
  amount: { amount: '0.30', code: 'USD' },
};
const invoice = {
  id: 4,
  invoice_number: '00045',
  customerid: 17,
  create_date: '2024-02-29',
  due_date: '2024-03-15',
  currency_code: 'USD',
  amount: { amount: '0.30', code: 'USD' },
  lines: [line],
};
const data = { clients: [contact], invoices: [invoice] };
const content = (result, name) => result.files.find((file) => file.name === name)?.content;

// A small independent CSV reader for assertions, including embedded CRLF and quoting.
function read(csv) {
  assert.ok(csv, 'Expected a non-empty CSV file');
  assert.ok(csv.endsWith('\r\n'));
  let quoted = false,
    fields = [],
    v = '',
    results = [];
  csv = csv.replace(/^\uFEFF/, '');
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (ch === '"') {
      if (quoted && csv[i + 1] === '"') {
        v += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      fields.push(v);
      v = '';
    } else if (ch === '\r' && !quoted) {
      assert.equal(csv[++i], '\n');
      fields.push(v);
      results.push(fields);
      fields = [];
      v = '';
    } else v += ch;
  }
  assert.equal(quoted, false);
  const headers = results.shift();
  assert.equal(new Set(headers).size, headers.length);
  return results.map((values) => {
    assert.equal(values.length, headers.length);
    return Object.fromEntries(headers.map((k, i) => [k, values[i]]));
  });
}

test('JSON round-trips raw records including arrays and precision without modifying them', () => {
  const original = structuredClone(data);
  const result = buildExport(data, 'json');
  assert.equal(result.files.length, 1);
  assert.deepEqual(JSON.parse(content(result, 'freshbooks.json')), original);
  for (const format of ['csv', 'xero', 'qbo']) buildExport(data, format);
  assert.deepEqual(data, original);
});

test('CSV preserves nested money, optional fields, raw Unicode, quotes, arrays and line relationships', () => {
  const result = buildExport(
    {
      ...data,
      invoices: [
        invoice,
        {
          ...invoice,
          id: 8,
          lines: [line, line],
          notes: 'a\rb\r\nc',
          addresses: [{ city: '東京' }],
          'amount.amount': 'literal key',
        },
      ],
    },
    'csv',
  );
  const clients = read(content(result, 'clients.csv'));
  const parents = read(content(result, 'invoices.csv'));
  const children = read(content(result, 'invoices-lines.csv'));
  assert.equal(clients[0].organization, 'Québec, LLC');
  assert.equal(clients[0].p_code, '00128');
  assert.equal(parents[0]['amount.amount'], '0.30');
  assert.equal(parents[1]['amount\\.amount'], 'literal key');
  assert.equal(parents[0].notes, '');
  assert.equal(parents[1].notes, 'a\rb\r\nc');
  assert.equal(JSON.parse(parents[1].addresses)[0].city, '東京');
  assert.equal(children[2]['line.description'], line.description);
  assert.equal(children[2]['line.unit_cost.amount'], '0.10');
  assert.deepEqual(
    children.map((c) => [c.parent_row, c.parent_id, c.line_number]),
    [
      ['1', '4', '1'],
      ['2', '8', '1'],
      ['2', '8', '2'],
    ],
  );
});

test('CSV guards formula-like headers and fields while retaining signed decimal amounts', () => {
  const tricky = [
    '=1+1',
    '+9+8',
    '-3+1',
    '@name',
    ' \t=now()',
    '\nstart',
    '\r=1',
    '＝1+2',
    '＠foo',
    ' ＋foo',
    '\u200b=1',
    '\ufe66 1+1',
    '\u2060=1',
    '\u200e@x',
    '\u00ad+1',
  ];
  const result = buildExport(
    {
      clients: tricky.map((s) => ({ '=header': s, value: '-15.60', text: '="hello",\r\n"other"' })),
    },
    'csv',
  );
  assert.equal(result.warnings.length, 1);
  const rows = read(content(result, 'clients.csv'));
  for (const [i, row] of rows.entries()) {
    assert.equal(row["'=header"], "'" + tricky[i]);
    assert.equal(row.value, '-15.60');
    assert.equal(row.text, '\'="hello",\r\n"other"');
  }
});

test('Xero maps dated draft invoice lines to the client, keeps leading zeros and does not guess tax or accounts', () => {
  const input = {
    clients: [contact],
    invoices: [
      {
        ...invoice,
        discount_value: '5.0000',
        po_number: '009',
        lines: [line, { ...line, taxName1: 'Local', taxAmount1: '8.25' }],
      },
    ],
  };
  const result = buildExport(input, 'xero');
  const [x] = read(content(result, 'xero-contacts-001.csv'));
  assert.equal(x['*ContactName'], contact.organization);
  assert.equal(x.EmailAddress, contact.email);
  assert.equal(x.POPostalCode, '00128');
  const lines = read(content(result, 'xero-invoices-001.csv'));
  assert.equal(lines.length, 2);
  for (const r of lines) {
    assert.equal(r['*ContactName'], contact.organization);
    assert.equal(r['*InvoiceNumber'], '00045');
    assert.equal(r.Reference, '009');
    assert.equal(r['*InvoiceDate'], '02/29/2024');
    assert.equal(r['*DueDate'], '03/15/2024');
    assert.equal(r['*TaxType'], '');
    assert.equal(r['*AccountCode'], '');
    assert.equal(r.Discount, '5.00');
    assert.equal(r['*UnitAmount'], '0.10');
    assert.equal(r['*Quantity'], '3');
    assert.equal(r.Currency, 'USD');
  }
  assert.deepEqual(JSON.parse(content(result, 'reference.json')), input);
  assert.match(content(result, 'README.txt'), /tax-exclusive/);
  const global = buildExport(input, 'xero', { dateFormat: 'DD/MM/YYYY' });
  assert.equal(read(content(global, 'xero-invoices-001.csv'))[0]['*InvoiceDate'], '29/02/2024');
});

test('QuickBooks US maps customers, computes decimal amounts without float noise, and preserves dates', () => {
  const source = { ...data, invoices: [{ ...invoice, lines: [{ ...line, amount: undefined }] }] };
  const result = buildExport(source, 'qbo');
  const [c] = read(content(result, 'qbo-customers-001.csv'));
  const [r] = read(content(result, 'qbo-invoices-001.csv'));
  assert.equal(c.Name, contact.organization);
  assert.equal(r.Customer, c.Name);
  assert.equal(r['Invoice number'], '00045');
  assert.equal(r['Invoice date'], '02/29/2024');
  assert.equal(r['Due date'], '03/15/2024');
  assert.equal(r['Item amount'], '0.30');
  assert.match(content(result, 'README.txt'), /sales tax/);
  assert.equal(content(result, 'review.csv'), undefined);
});

test('QuickBooks quarantines whole invoices that would distort balances or fail the importer', () => {
  const invalid = [
    { invoice_number: '' },
    { payment_status: 'paid' },
    { autobill_status: 'success' },
    { autobill_status: 'retry' },
    { last_order_status: 'pending' },
    { dispute_status: 'disputed' },
    { status: 7 },
    { discount_total: { amount: '-2.00' } },
    { discount_value: '2' },
    { due_date: '2023-02-29' },
    { lines: [{ ...line, taxAmount1: '10' }] },
    { currency_code: 'CAD' },
    { lines: [line, { ...line, qty: '-1' }] },
    { amount: { amount: '1.30' } },
    { outstanding: { amount: '0.00' } },
    { lines: [] },
    { customerid: 999 },
    { v3_status: 'draft' },
    { vis_state: 1 },
    { lines: [{ ...line, qty: '=2' }] },
  ].map((change, i) => ({ ...invoice, invoice_number: String(i + 1), ...change }));
  const result = buildExport({ ...data, invoices: [invoice, ...invalid] }, 'qbo');
  assert.equal(read(content(result, 'review.csv')).length, invalid.length);
  assert.equal(read(content(result, 'qbo-invoices-001.csv')).length, 1);
  assert.deepEqual(JSON.parse(content(result, 'reference.json')).invoices.slice(1), invalid);
  assert.match(result.warnings.join(' '), /manual review/);
});

test('Contact and invoice ambiguity is flagged, never silently merged or guessed', () => {
  for (const format of ['xero', 'qbo']) {
    const result = buildExport(
      {
        clients: [contact, { ...contact, id: 18, organization: 'Québec, llc' }],
        invoices: [invoice],
      },
      format,
    );
    assert.equal(read(content(result, 'review.csv')).length, 3);
    const repeated = buildExport({ ...data, invoices: [invoice, invoice] }, format);
    assert.equal(read(content(repeated, 'review.csv')).length, 2);
    assert.equal(content(repeated, format + '-invoices-001.csv'), undefined);
  }
  const qbo = buildExport(
    {
      clients: [
        { ...contact, organization: 'Invalid: Name' },
        { ...contact, id: 2, organization: 'Example', p_code: 'X'.repeat(31) },
      ],
    },
    'qbo',
  );
  assert.equal(read(content(qbo, 'review.csv')).length, 2);
});

test('Import batches respect row and invoice limits without splitting invoices', () => {
  const invoices = Array.from({ length: 101 }, (_, i) => ({
    ...invoice,
    invoice_number: 'Inv-' + i,
  }));
  const result = buildExport({ ...data, invoices }, 'qbo');
  assert.equal(read(content(result, 'qbo-invoices-001.csv')).length, 100);
  assert.equal(read(content(result, 'qbo-invoices-002.csv')).length, 1);
  for (const [format, limit] of [
    ['xero', 500],
    ['qbo', 999],
  ]) {
    const many = (n) => ({
      ...invoice,
      amount: undefined,
      invoice_number: 'Inv-' + n,
      lines: Array(n).fill(line),
    });
    const batch = buildExport(
      { ...data, invoices: [many(limit - 1), many(2), many(limit + 1)] },
      format,
    );
    assert.equal(read(content(batch, format + '-invoices-001.csv')).length, limit - 1);
    assert.equal(read(content(batch, format + '-invoices-002.csv')).length, 2);
    assert.equal(read(content(batch, 'review.csv')).length, 1);
  }
});

test('QuickBooks contact files respect byte limits for multibyte addresses', () => {
  const clients = Array.from({ length: 400 }, (_, id) => ({
    ...contact,
    id,
    organization: 'Example ' + id,
    p_street: '東'.repeat(1900),
  }));
  const result = buildExport({ clients }, 'qbo');
  const batches = result.files.filter((f) => f.name.startsWith('qbo-customers'));
  assert.equal(batches.length, 2);
  assert.ok(batches.every((f) => Buffer.byteLength(f.content) <= 2000000));
  assert.equal(
    batches.map((f) => f.content.split('\r\n').length - 2).reduce((a, b) => a + b),
    clients.length,
  );
});

test('Unknown formats, invalid resource names and unexpected auth responses are rejected', () => {
  assert.throws(() => buildExport(data, 'unsupported'));
  assert.throws(() => buildExport({ '../metadata': [] }, 'csv'));
  assert.throws(() => buildExport({ access_token: 'example' }, 'json'));
  assert.throws(() => buildExport(data, 'xero', { dateFormat: 'YY' }));
  assert.equal(buildExport({ clients: [] }, 'csv').warnings.length, 1);
  assert.ok(content(buildExport({ expenses: [{ id: 5 }] }, 'xero'), 'reference-expenses.csv'));
});

test('Maple Studio demo covers each selectable API resource with reconciling example records', async () => {
  const { SAMPLE } = await import('../src/sample.js');
  const { RESOURCES } = await import('../src/freshbooks.js');
  assert.deepEqual(Object.keys(SAMPLE).sort(), RESOURCES.map((r) => r.id).sort());
  const { invoices, clients } = SAMPLE;
  assert.equal(Object.values(SAMPLE).flat().length, 36);
  for (const inv of invoices) {
    assert.ok(clients.some((c) => c.id === inv.customerid));
    assert.equal(
      Number(inv.amount.amount),
      inv.lines.reduce((sum, l) => sum + Number(l.amount.amount), 0),
    );
    assert.equal(
      Number(inv.amount.amount),
      Number(inv.outstanding.amount) + Number(inv.paid.amount),
    );
  }
  for (const payment of SAMPLE.payments)
    assert.deepEqual(invoices.find((i) => i.id === payment.invoiceid).paid, payment.amount);
  for (const payment of SAMPLE.billPayments)
    assert.deepEqual(SAMPLE.bills.find((b) => b.id === payment.billid).paid, payment.amount);
  for (const entry of SAMPLE.timeEntries) {
    const project = SAMPLE.projects.find((p) => p.id === entry.project_id);
    assert.equal(entry.duration, project.logged_duration);
    assert.equal(entry.client_id, project.client_id);
    assert.ok(SAMPLE.services.some((s) => s.id === entry.service_id));
  }
  const csv = buildExport(SAMPLE, 'csv');
  assert.equal(csv.warnings.length, 0);
  assert.equal(csv.files.length, 21);
  assert.ok(csv.files.every((f) => read(f.content).length > 0));
  const qbo = buildExport({ clients, invoices }, 'qbo');
  const xero = buildExport({ clients, invoices }, 'xero');
  assert.equal(read(content(qbo, 'qbo-invoices-001.csv')).length, 3);
  assert.equal(read(content(qbo, 'review.csv')).length, 2);
  assert.equal(read(content(xero, 'xero-invoices-001.csv')).length, 3);
  for (const report of [xero, qbo]) {
    const reviewed = read(content(report, 'review.csv'));
    assert.equal(reviewed.length, 2);
    assert.ok(reviewed.every((r) => /Reconcile/.test(r.Reason)));
    assert.deepEqual(JSON.parse(content(report, 'reference.json')), { clients, invoices });
    assert.match(content(report, 'README.txt'), /settled balance/);
  }
});

test('Both presets set aside settled, underpaid and credited invoices for reconciliation', () => {
  const invoices = [
    { paid: { amount: '0.01' } },
    { payment_status: 'paid' },
    { autobill_status: 'success' },
    { autobill_status: 'retry' },
    { last_order_status: 'pending' },
    { dispute_status: 'disputed' },
    { status: 7 },
    { display_status: 'partial' },
    { v3_status: 'autopaid' },
    { date_paid: '2024-03-05' },
    { status: 4 },
    { net_paid_amount: { amount: '0.20' } },
    { outstanding: { amount: '0.29' } },
  ].map((change, i) => ({ ...invoice, invoice_number: 'Case-' + i, ...change }));
  for (const format of ['xero', 'qbo']) {
    const report = buildExport({ ...data, invoices }, format);
    assert.equal(content(report, format + '-invoices-001.csv'), undefined);
    assert.equal(read(content(report, 'review.csv')).length, invoices.length);
    assert.deepEqual(JSON.parse(content(report, 'reference.json')).invoices, invoices);
  }
});

test('QuickBooks detects partial payments from status fields and keeps rounded totals authoritative', () => {
  const split = {
    ...invoice,
    invoice_number: 'B',
    lines: [{ ...line, unit_cost: { amount: '0.0999' } }],
  };
  const result = buildExport(
    {
      clients: [contact],
      invoices: [
        split,
        { ...invoice, status: 8 },
        { ...invoice, invoice_number: 'C', v3_status: 'deposit-paid' },
      ],
    },
    'qbo',
  );
  assert.equal(read(content(result, 'review.csv')).length, 2);
  const [row] = read(content(result, 'qbo-invoices-001.csv'));
  assert.equal(row['Item amount'], '0.30');
  assert.equal(row['Item rate'], '');
});

test('an empty source key keeps its own CSV column', () => {
  const result = buildExport({ clients: [{ id: 1, '': { id: 9 } }] }, 'csv');
  const [header, row] = result.files[0].content.replace('\uFEFF', '').trim().split('\r\n');
  assert.equal(header, 'id,.id');
  assert.equal(row, '1,9');
});
