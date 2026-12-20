// Pure browser-side conversions. Only pass arrays of FreshBooks records, never the OAuth response.
const encoder = new TextEncoder();
const csvFile = (name, content) => ({
  name: name + '.csv',
  content,
  type: 'text/csv;charset=utf-8',
});
const jsonFile = (name, data) => ({
  name: name + '.json',
  content: JSON.stringify(data, null, 2) + '\n',
  type: 'application/json',
});
const str = (v) => String(v ?? '').trim();
const amount = (v) => str(v && typeof v === 'object' ? v.amount : v);
const decimal = (v) => /^-?\d{1,32}(?:\.\d{1,16})?$/.test(v);
const nonzero = (v) => !!amount(v) && !/^-?0+(?:\.0+)?$/.test(amount(v));
const fullName = (c) => [str(c.fname), str(c.lname)].filter(Boolean).join(' ');
const customer = (c) => str(c.organization) || fullName(c) || str(c.email);
const clientID = (c) => str(c.id ?? c.userid ?? c.customerid ?? c.clientid);

function guardedField(s) {
  // Test the NFKC form so small, superscript and full-width signs count, and skip
  // invisible format characters such as word joiners and direction marks.
  return (
    /^[\s\x00-\x1f\p{Cf}]*[=+\-@]|^[\t\r\n]/u.test(s.normalize('NFKC')) &&
    !/^-\d+(?:\.\d+)?$/.test(s)
  );
}

function identity(value) {
  const s = str(value).normalize('NFKC').toLowerCase();
  return guardedField(s) ? "'" + s : s;
}

// Quoting alone doesn't prevent a spreadsheet from evaluating a formula. Protect headers too.
// Preserve signed negative decimals so refunds and credits remain usable as numbers.
function makeCSV(warnings) {
  let guarded = false;
  function field(value) {
    let s = String(value ?? '');
    if (guardedField(s)) {
      s = "'" + s;
      if (!guarded)
        warnings.push(
          'An apostrophe was added before formula-like CSV fields. Check these as text, especially phone numbers. JSON keeps original values.',
        );
      guarded = true;
    }
    return /[",;\t\r\n]|^\s|\s$/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  }
  return (fields) => fields.map(field).join(',') + '\r\n';
}

// Escape dots and backslashes in source keys to prevent a literal "amount.code" from
// overwriting amount: {code: ...}. Arrays retain their JSON representation.
function flatten(value, output, path) {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) {
    for (const [k, v] of Object.entries(value)) {
      const part = k.replace(/[.\\]/g, '\\$&');
      flatten(v, output, path === undefined ? part : path + '.' + part);
    }
  } else {
    output.set(path ?? '', value && typeof value === 'object' ? JSON.stringify(value) : value);
  }
}

function tableCSV(records, row) {
  const headers = new Set();
  // Discover columns first. Don't retain a second copy of the entire export as maps.
  const fields = new Map();
  for (const record of records) {
    fields.clear();
    if (Object.keys(record).length) flatten(record, fields);
    for (const key of fields.keys()) headers.add(key);
  }
  const keys = headers.size ? [...headers] : ['id'];
  return (
    '\uFEFF' +
    row(keys) +
    records
      .map((record) => {
        fields.clear();
        flatten(record, fields);
        return row(keys.map((key) => fields.get(key)));
      })
      .join('')
  );
}

function generalCSV(entries, row, prefix = '') {
  const files = [];
  for (const [key, records] of entries) {
    const children = [];
    const parents = records.map((record, i) => {
      if (!Array.isArray(record.lines)) return record;
      const { lines, ...rest } = record;
      lines.forEach((line, index) =>
        children.push({
          parent_row: i + 1,
          parent_id:
            record.id ?? record.invoiceid ?? record.estimateid ?? record.billid ?? record.creditid,
          parent_number:
            record.invoice_number ??
            record.estimate_number ??
            record.bill_number ??
            record.credit_number,
          line_number: index + 1,
          line,
        }),
      );
      return rest;
    });
    files.push(csvFile(prefix + key, tableCSV(parents, row)));
    if (children.length) files.push(csvFile(prefix + key + '-lines', tableCSV(children, row)));
  }
  return files;
}

const XERO_CONTACT = [
  '*ContactName',
  'AccountNumber',
  'EmailAddress',
  'FirstName',
  'LastName',
  'POAttentionTo',
  'POAddressLine1',
  'POAddressLine2',
  'POAddressLine3',
  'POAddressLine4',
  'POCity',
  'PORegion',
  'POPostalCode',
  'POCountry',
  'SAAttentionTo',
  'SAAddressLine1',
  'SAAddressLine2',
  'SAAddressLine3',
  'SAAddressLine4',
  'SACity',
  'SARegion',
  'SAPostalCode',
  'SACountry',
  'PhoneNumber',
  'MobileNumber',
  'FaxNumber',
];
const XERO_INVOICE = [
  '*ContactName',
  'EmailAddress',
  'POAddressLine1',
  'POAddressLine2',
  'POAddressLine3',
  'POAddressLine4',
  'POCity',
  'PORegion',
  'POPostalCode',
  'POCountry',
  '*InvoiceNumber',
  'Reference',
  '*InvoiceDate',
  '*DueDate',
  'Total',
  'InventoryItemCode',
  '*Description',
  '*Quantity',
  '*UnitAmount',
  'Discount',
  '*AccountCode',
  '*TaxType',
  'TaxAmount',
  'TrackingName1',
  'TrackingOption1',
  'TrackingName2',
  'TrackingOption2',
  'Currency',
  'BrandingTheme',
];
const QBO_CONTACT = [
  'Name',
  'Company',
  'Email',
  'Phone',
  'Mobile',
  'Fax',
  'Street',
  'City',
  'State',
  'ZIP code',
  'Country',
];
const QBO_INVOICE = [
  'Invoice number',
  'Customer',
  'Invoice date',
  'Due date',
  'Item description',
  'Item quantity',
  'Item rate',
  'Item amount',
];

function contactRow(c, name, xero) {
  const phone = c.bus_phone || c.home_phone;
  if (xero)
    return [
      name,
      '',
      c.email,
      c.fname,
      c.lname,
      '',
      c.p_street,
      c.p_street2,
      '',
      '',
      c.p_city,
      c.p_province,
      c.p_code,
      c.p_country,
      '',
      c.s_street,
      c.s_street2,
      '',
      '',
      c.s_city,
      c.s_province,
      c.s_code,
      c.s_country,
      phone,
      c.mob_phone,
      c.fax,
    ];
  return [
    name,
    c.organization,
    c.email,
    phone,
    c.mob_phone,
    c.fax,
    [c.p_street, c.p_street2].filter(Boolean).join(', '),
    c.p_city,
    c.p_province,
    c.p_code,
    c.p_country,
  ];
}

function checkContact(fields, xero) {
  if (!fields[0]) return 'Missing customer name and email';
  const email = str(fields[2]);
  if (email && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return 'Check email address';
  if (xero) return '';
  if (/[\t\r\n:"]/.test(fields[0])) return 'Name contains unsupported punctuation or whitespace';
  const limits = [100, 50, 100, 21, 21, 21, 2000, 255, 255, 30, 255];
  const index = fields.findIndex(
    (s, i) => String(s ?? '').length + Number(guardedField(String(s ?? ''))) > limits[i],
  );
  return index < 0 ? '' : QBO_CONTACT[index] + ' exceeds the QuickBooks length limit';
}

function invoiceDate(s, dateFormat) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(str(s));
  if (!m) return '';
  const [, year, month, day] = m;
  const date = new Date(m[0] + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== m[0]) return '';
  return (dateFormat === 'DD/MM/YYYY' ? day + '/' + month : month + '/' + day) + '/' + year;
}

// Compare and multiply in decimal units, without rounding money through IEEE-754.
function fixed(value) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(16, '0'));
}

function product(a, b) {
  const raw = (fixed(a) * fixed(b)).toString().padStart(33, '0');
  return raw.slice(0, -32) + '.' + raw.slice(-32).replace(/0+$/, '').padEnd(2, '0');
}

function invoiceRows(inv, name, xero, dateFormat) {
  const number = str(inv.invoice_number);
  const date = invoiceDate(inv.create_date, dateFormat);
  const due = invoiceDate(inv.due_date, dateFormat);
  const total = amount(inv.amount);
  const code = str(
    inv.currency_code ||
      inv.amount?.code ||
      inv.lines?.[0]?.unit_cost?.code ||
      inv.lines?.[0]?.amount?.code,
  ).toUpperCase();
  const discount = amount(inv.discount_value);
  if (!name) return 'Missing customer or customer needs review';
  if (!number) return 'Missing invoice number';
  if (!date || (!due && (!xero || inv.due_date))) return 'Check invoice or due date';
  if (!Array.isArray(inv.lines) || !inv.lines.length) return 'Missing invoice lines';
  if (Number(inv.vis_state) === 1) return 'Deleted invoice';
  if (
    code &&
    (!/^[A-Z]{3}$/.test(code) || (inv.amount?.code && str(inv.amount.code).toUpperCase() !== code))
  )
    return 'Check invoice currency';
  if (total && (!decimal(total) || total.startsWith('-'))) return 'Check invoice total';
  if (nonzero(inv.discount_total) && !nonzero(discount)) return 'Check flat discount';
  if (
    nonzero(discount) &&
    (!xero || !/^\d+(?:\.\d{1,2}0*)?$/.test(discount) || Number(discount) > 100)
  )
    return 'Unsupported discount';
  // Both importers create invoices without the FreshBooks payment history. Keep
  // settled and partly settled records out of the numbered import files entirely.
  const states = [
    inv.payment_status,
    inv.display_status,
    inv.v3_status,
    inv.deposit_status,
    inv.autobill_status,
    inv.last_order_status,
    inv.dispute_status,
  ].map(identity);
  if (
    nonzero(inv.paid) ||
    nonzero(inv.net_paid_amount) ||
    inv.date_paid ||
    [4, 5, 8].includes(Number(inv.status)) ||
    states.some((s) =>
      [
        'success',
        'autopaid',
        'paid',
        'partial',
        'partially_paid',
        'overpaid',
        'deposit-partial',
        'deposit-paid',
      ].includes(s),
    )
  )
    return 'Payment or credit already applied. Reconcile separately.';
  if (
    inv.outstanding != null &&
    total &&
    (!decimal(amount(inv.outstanding)) || fixed(amount(inv.outstanding)) !== fixed(total))
  )
    return 'Outstanding balance differs from total. Reconcile separately.';
  if (
    ['0', '6', '7'].includes(str(inv.status)) ||
    states.some((s) =>
      [
        'failed',
        'retry',
        'disputed',
        'declined',
        'pending',
        'processing',
        'in_progress',
        'chargeback',
      ].includes(s),
    ) ||
    (inv.dispute_status && !['none', 'false', '0'].includes(identity(inv.dispute_status)))
  )
    return 'Check invoice status';
  if (!xero) {
    if (code && code !== 'USD') return 'Set up foreign currency in QuickBooks';
    if (Number(inv.status) === 1 || states.includes('draft')) return 'Draft invoice';
    if (nonzero(inv.tax_total) || nonzero(inv.tax_amount)) return 'Sales tax requires manual entry';
  }

  const rows = [];
  let itemSum = 0n;
  for (const line of inv.lines) {
    if (!line || typeof line !== 'object') return 'Invalid line item';
    const desc = [...new Set([str(line.name), str(line.description)].filter(Boolean))].join(' — ');
    const qty = str(line.qty);
    const unit = amount(line.unit_cost);
    const lineTotal = amount(line.amount);
    if (!decimal(qty) || !decimal(unit)) return 'Missing or invalid quantity or rate';
    if (
      [line.unit_cost?.code, line.amount?.code].some(
        (c) => c && code && str(c).toUpperCase() !== code,
      )
    )
      return 'Mixed currencies';
    if (xero) {
      const pct = nonzero(discount) ? discount.replace(/(\.\d{2})0+$/, '$1') : '';
      rows.push([
        name,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        number,
        inv.po_number,
        date,
        due,
        '',
        '',
        desc,
        qty,
        unit,
        pct,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        code,
        '',
      ]);
    } else {
      if (
        nonzero(line.taxAmount1) ||
        nonzero(line.taxAmount2) ||
        nonzero(line.tax1) ||
        nonzero(line.tax2)
      )
        return 'Sales tax requires manual entry';
      if ([qty, unit, lineTotal].some((s) => s.startsWith('-'))) return 'Negative line item';
      const calculated = product(qty, unit);
      const itemAmount = lineTotal || calculated;
      if (!decimal(itemAmount)) return 'Check line amount';
      // The source amount can include rounding. Avoid inviting a different calculation
      // in QuickBooks if the rate times quantity differs from the recorded amount.
      const exact = decimal(calculated) && fixed(itemAmount) === fixed(calculated);
      itemSum += fixed(itemAmount);
      rows.push([number, name, date, due, desc, exact ? qty : '', exact ? unit : '', itemAmount]);
    }
  }
  if (!xero && total && itemSum !== fixed(total)) return 'Line amounts differ from invoice total';
  return rows;
}

// Every group is indivisible. Never split the lines of an invoice across files.
function batches(files, base, columns, row, maxRows, maxGroups, maxBytes = Infinity) {
  const header = row(columns);
  const headerBytes = encoder.encode(header).byteLength;
  let current = header,
    rows = 0,
    count = 0,
    sequence = 0,
    bytes = headerBytes;
  function close() {
    if (!count) return;
    files.push(csvFile(base + '-' + String(++sequence).padStart(3, '0'), current));
    current = header;
    rows = 0;
    count = 0;
    bytes = headerBytes;
  }
  function add(group) {
    if (group.length > maxRows) return false;
    const block = group.map(row).join('');
    const size = maxBytes < Infinity ? encoder.encode(block).byteLength : 0;
    if (size + headerBytes > maxBytes) return false;
    if (rows + group.length > maxRows || count >= maxGroups || bytes + size > maxBytes) close();
    rows += group.length;
    count++;
    bytes += size;
    current += block;
    return true;
  }
  return { add, close };
}

function counts(records, key) {
  const result = new Map();
  for (const record of records) {
    const value = identity(key(record));
    result.set(value, (result.get(value) || 0) + 1);
  }
  return result;
}

const XERO_HELP = 'https://central.xero.com/0/article/';
const QBO_HELP = 'https://quickbooks.intuit.com/learn-support/en-us/help-article/';

function guide(xero, dateFormat, warnings, hasInvoices) {
  const lines = [
    xero ? 'Xero import guide' : 'QuickBooks Online US import guide',
    '',
    'These files contain private financial records. Store them securely. Use reference.json to verify original FreshBooks fields.',
    'Only import the numbered CSV files. Review any entries in review.csv separately. Correct them in the destination or a fresh template.',
    'Check for duplicates before importing. Try a small batch first and compare names, amounts and dates with the originals.',
    'Import CSV columns as text when inspecting them in a spreadsheet to preserve leading zeros and prevent formula evaluation.',
    '',
  ];
  if (hasInvoices)
    lines.push(
      'Invoices with detected payments, credits or changed balances are excluded. Reconcile them separately using review.csv and the complete source records in reference.json. Importing them again could duplicate revenue or reopen a settled balance.',
      '',
    );
  if (warnings.length) lines.push('Review before importing', ...warnings.map((w) => '- ' + w), '');
  if (xero) {
    lines.push(
      'In Contacts > All contacts, open the menu and select Import. Compare the contacts CSV to the template for your region. Copy matching columns into the template if they differ.',
      'Review exact contact names before confirming. Leave empty fields set to be ignored when updating existing contacts.',
      XERO_HELP + 'Import-contacts-into-Xero',
    );
    if (hasInvoices)
      lines.push(
        '',
        'Open Sales > Invoices > Import. Check the headings against your Xero template. Dates use ' +
          dateFormat +
          ' and amounts use a decimal point.',
        'Select tax-exclusive prices. Add the exact account codes and tax names from your organization. Add any missing currencies. Multiple lines share an invoice number.',
        'The CSV leaves tax and account fields empty for local mapping. Verify taxes, discounts, rounding, totals and payments against reference.json before approving drafts.',
        XERO_HELP + 'Import-customer-invoices-' + (dateFormat === 'DD/MM/YYYY' ? 'GL' : 'US'),
      );
  } else {
    lines.push(
      'Open Settings > Import data > Customers. Choose a customers CSV and map Name to the customer name. Check for conflicts with existing customers, employees and vendors.',
      'Confirm currency for each customer before importing invoices. A customer CSV does not transfer opening balances.',
      QBO_HELP +
        'customer-list/import-customers-vendors-email-contacts-quickbooks/L12erg8Db_US_en_US',
    );
    if (hasInvoices)
      lines.push(
        '',
        'Use Settings > Import data > Invoices only if sales tax is not configured. Select ' +
          dateFormat +
          ' and map Invoice number, Customer, Invoice date, Due date and Item amount.',
        'Map the optional line details as needed. QuickBooks may assign a generic sales item. Verify income accounts, totals and balances before confirming.',
        'The US preset covers USD invoices. Tax, discounts, negative charges, payments, credits, drafts and other cases that need manual entry appear in review.csv when detected.',
        QBO_HELP + 'import-export-data-files/import-multiple-invoices/L7E9Xrd8l_US_en_US',
      );
  }
  return lines.join('\r\n') + '\r\n';
}

function accounting(data, format, dateFormat, files, warnings, row) {
  const xero = format === 'xero';
  const clients = data.clients ?? [];
  const invoices = data.invoices ?? [];
  const names = new Map();
  const duplicates = counts(clients, customer);
  const ids = counts(clients, clientID);
  const numbers = counts(invoices, (i) => i.invoice_number);
  const review = [];
  const contacts = batches(
    files,
    xero ? 'xero-contacts' : 'qbo-customers',
    xero ? XERO_CONTACT : QBO_CONTACT,
    row,
    xero ? 1000 : 999,
    Infinity,
    xero ? Infinity : 2000000,
  );
  for (const client of clients) {
    const id = clientID(client);
    const name = customer(client);
    const fields = contactRow(client, name, xero);
    const problem =
      checkContact(fields, xero) ||
      (duplicates.get(identity(name)) > 1 && 'Duplicate contact name') ||
      (id && ids.get(identity(id)) > 1 && 'Duplicate customer ID') ||
      (!contacts.add([fields]) && 'Record exceeds file size limit');
    if (problem) review.push(['Client', id, '', name, '', '', problem]);
    else if (id) names.set(id, name);
  }
  contacts.close();
  const importInvoices = batches(
    files,
    format + '-invoices',
    xero ? XERO_INVOICE : QBO_INVOICE,
    row,
    xero ? 500 : 999,
    xero ? 500 : 100,
  );
  for (const inv of invoices) {
    const id = str(inv.customerid ?? inv.clientid ?? inv.userid);
    const name = names.get(id) || (!clients.length ? customer(inv) : '');
    const group =
      numbers.get(identity(inv.invoice_number)) > 1
        ? 'Duplicate invoice number'
        : invoiceRows(inv, name, xero, dateFormat);
    const problem =
      typeof group === 'string'
        ? group
        : !importInvoices.add(group) && 'Too many lines for one file';
    if (problem)
      review.push([
        'Invoice',
        inv.id ?? inv.invoiceid,
        inv.invoice_number,
        name || customer(inv),
        amount(inv.amount),
        inv.currency_code || inv.amount?.code,
        problem,
      ]);
  }
  importInvoices.close();

  if (review.length) {
    files.push(
      csvFile(
        'review',
        row([
          'Type',
          'FreshBooks ID',
          'Invoice number',
          'Customer',
          'Amount',
          'Currency',
          'Reason',
        ]) + review.map(row).join(''),
      ),
    );
    warnings.push(
      review.length +
        (review.length === 1 ? ' record needs' : ' records need') +
        ' manual review. See review.csv for entries excluded from the import files.',
    );
  }
  if (invoices.length)
    warnings.push(
      xero
        ? 'Xero imports drafts. Set accounts and taxes, verify totals and reconcile payments before approval.'
        : 'QuickBooks Online US invoice import requires sales tax to be off. Payments and balances do not transfer.',
    );
  const extras = Object.entries(data).filter(([key]) => key !== 'clients' && key !== 'invoices');
  if (extras.length) {
    files.push(...generalCSV(extras, row, 'reference-'));
    warnings.push(
      'Additional resources are reference CSVs. Only customers and invoices have import mappings.',
    );
  }
  files.push(jsonFile('reference', data));
  files.push({
    name: 'README.txt',
    type: 'text/plain;charset=utf-8',
    content: guide(xero, dateFormat, warnings, !!invoices.length),
  });
}

/** Returns plain UTF-8 file contents for the caller to save directly or pack into a ZIP. */
export function buildExport(data, format, { dateFormat = 'MM/DD/YYYY' } = {}) {
  const files = [],
    warnings = [];
  const row = makeCSV(warnings);
  const entries = Object.entries(data);
  if (
    !entries.length ||
    entries.some(
      ([key, records]) =>
        !/^[a-z][a-zA-Z0-9_]*$/.test(key) ||
        !Array.isArray(records) ||
        records.some((r) => !r || typeof r !== 'object' || Array.isArray(r)),
    )
  ) {
    throw new Error('Expected FreshBooks record lists.');
  }
  if (entries.every(([, records]) => !records.length))
    warnings.push('FreshBooks returned no records for this selection.');
  if (format === 'json') files.push(jsonFile('freshbooks', data));
  else if (format === 'csv') files.push(...generalCSV(entries, row));
  else if (format === 'xero' || format === 'qbo') {
    if (!['MM/DD/YYYY', 'DD/MM/YYYY'].includes(dateFormat))
      throw new Error('Unsupported date format.');
    accounting(data, format, dateFormat, files, warnings, row);
  } else throw new Error('Unknown export format.');
  return { files, warnings };
}
