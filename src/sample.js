// Fictional 2026 records for Maple Studio. Demo data never needs an API request.
const usd = (cents) => ({ amount: (cents / 100).toFixed(2), code: 'USD' });
const clients = [
  {
    id: 101,
    userid: 101,
    organization: 'Alder & Ink Books',
    fname: 'Sam',
    lname: 'Example',
    email: 'alder@example.com',
    p_street: '14 Example Lane',
    p_city: 'Sampleton',
    p_province: 'VT',
    p_code: '05001',
    p_country: 'United States',
    currency_code: 'USD',
  },
  {
    id: 102,
    userid: 102,
    organization: 'Sprucehill Coffee Co.',
    fname: 'Robin',
    lname: 'Sample',
    email: 'sprucehill@example.org',
    p_street: '28 Sample Street',
    p_city: 'Exampleville',
    p_province: 'VT',
    p_code: '05401',
    p_country: 'United States',
    currency_code: 'USD',
  },
];

function documentFields(client, date, work) {
  const lines = work.map(([name, description, qty, cents], i) => ({
    lineid: i + 1,
    name,
    description,
    qty: String(qty),
    unit_cost: usd(cents),
    amount: usd(qty * cents),
    taxAmount1: '0',
    taxAmount2: '0',
  }));
  return {
    customerid: client.id,
    organization: client.organization,
    create_date: date,
    currency_code: 'USD',
    amount: usd(work.reduce((sum, [, , qty, cents]) => sum + qty * cents, 0)),
    lines,
  };
}

function invoice(id, client, date, due, work, paid = null) {
  const doc = documentFields(client, date, work);
  return {
    id,
    invoiceid: id,
    invoice_number: 'MS-' + id,
    ...doc,
    due_date: due,
    date_paid: paid,
    status: paid ? 4 : 2,
    display_status: paid ? 'paid' : 'sent',
    payment_status: paid ? 'paid' : 'unpaid',
    paid: paid ? doc.amount : usd(0),
    outstanding: paid ? usd(0) : doc.amount,
    notes: 'Thank you for working with Maple Studio.',
  };
}

const invoices = [
  invoice(
    1001,
    clients[0],
    '2026-02-03',
    '2026-03-05',
    [['Art direction', 'Spring book catalog', 5, 12500]],
    '2026-02-24',
  ),
  invoice(
    1002,
    clients[1],
    '2026-05-07',
    '2026-06-06',
    [['Illustration', 'Roastery mural concept', 1, 85000]],
    '2026-05-21',
  ),
  invoice(1003, clients[0], '2026-12-02', '2026-12-30', [
    ['Design', 'Book jacket layouts', 8, 11000],
    ['Illustration', 'Chapter ornaments', 3, 17500],
  ]),
  invoice(1004, clients[1], '2026-12-04', '2026-12-31', [
    ['Art direction', 'Winter coffee packaging', 6, 12500],
  ]),
];

const expenseCategories = [
  { id: 401, category: 'Printing and reproduction', is_cogs: true },
  { id: 402, category: 'Software subscriptions', is_cogs: false },
];
const billVendors = [
  {
    vendorid: 901,
    vendor_name: 'Paper Trail Proofs',
    primary_contact_email: 'proofs@example.com',
    currency_code: 'USD',
  },
  {
    vendorid: 902,
    vendor_name: 'Example Cloud Library',
    primary_contact_email: 'library@example.org',
    currency_code: 'USD',
  },
];
const bills = billVendors.map((vendor, i) => {
  const cost = usd(i ? 12000 : 38500);
  return {
    id: 911 + i,
    vendorid: vendor.vendorid,
    bill_number: 'B-' + (911 + i),
    issue_date: i ? '2026-06-15' : '2026-02-01',
    due_date: i ? '2026-07-15' : '2026-03-03',
    currency_code: 'USD',
    amount: cost,
    total_amount: cost,
    paid: cost,
    outstanding: usd(0),
    status: 'paid',
    lines: [
      {
        id: 921 + i,
        categoryid: expenseCategories[i].id,
        description: i ? 'Stock image subscription' : 'Catalog proof prints',
        quantity: '1',
        unit_cost: cost,
        amount: cost,
        total_amount: cost,
      },
    ],
  };
});

export const SAMPLE = {
  clients,
  invoices,
  estimates: [
    {
      id: 201,
      estimate_number: 'EST-201',
      display_status: 'sent',
      ...documentFields(clients[0], '2026-11-16', [['Design', 'Book fair banners', 4, 11000]]),
    },
    {
      id: 202,
      estimate_number: 'EST-202',
      display_status: 'draft',
      ...documentFields(clients[1], '2026-12-08', [
        ['Art direction', 'New café signage', 7, 12500],
      ]),
    },
  ],
  payments: invoices
    .filter((inv) => inv.date_paid)
    .map((inv, i) => ({
      id: 301 + i,
      invoiceid: inv.id,
      clientid: inv.customerid,
      date: inv.date_paid,
      amount: inv.paid,
      type: i ? 'Check' : 'Bank Transfer',
    })),
  expenses: [
    {
      id: 411,
      date: '2026-01-22',
      vendor: 'Example Paper Co.',
      categoryid: 401,
      category: expenseCategories[0],
      amount: usd(6425),
      notes: 'Paper swatch kit',
    },
    {
      id: 412,
      date: '2026-05-01',
      vendor: 'Sample Type Shop',
      categoryid: 402,
      category: expenseCategories[1],
      amount: usd(2400),
      notes: 'Font library',
    },
  ],
  expenseCategories,
  items: [
    {
      id: 501,
      name: 'Illustration',
      description: 'Chapter ornament',
      unit_cost: usd(17500),
      qty: '1',
    },
    {
      id: 502,
      name: 'Illustration package',
      description: 'Mural concept',
      unit_cost: usd(85000),
      qty: '1',
    },
  ],
  taxes: [
    { id: 511, name: 'Sample sales tax', amount: '6.00', compound: false },
    { id: 512, name: 'Sample local tax', amount: '1.00', compound: false },
  ],
  projects: [
    {
      id: 601,
      title: 'Winter book jackets',
      client_id: 101,
      billing_method: 'service_rate',
      active: true,
      logged_duration: 28800,
      due_date: '2026-12-14',
    },
    {
      id: 602,
      title: 'Coffee packaging',
      client_id: 102,
      billing_method: 'service_rate',
      active: true,
      logged_duration: 21600,
      due_date: '2026-12-15',
    },
  ],
  services: [
    { id: 701, name: 'Design', rate: '110.00', billable: true },
    { id: 702, name: 'Art direction', rate: '125.00', billable: true },
  ],
  timeEntries: [
    {
      id: 801,
      client_id: 101,
      project_id: 601,
      service_id: 701,
      started_at: '2026-12-01T13:00:00Z',
      duration: 28800,
      billable: true,
      billed: true,
      note: 'Book jacket layouts',
    },
    {
      id: 802,
      client_id: 102,
      project_id: 602,
      service_id: 702,
      started_at: '2026-12-03T14:00:00Z',
      duration: 21600,
      billable: true,
      billed: true,
      note: 'Winter coffee packaging',
    },
  ],
  bills,
  billPayments: bills.map((bill, i) => ({
    id: 931 + i,
    billid: bill.id,
    paid_date: i ? '2026-06-30' : '2026-02-16',
    payment_type: 'Bank Transfer',
    amount: bill.paid,
  })),
  billVendors,
  creditNotes: clients.map((client, i) => ({
    id: 941 + i,
    clientid: String(client.id),
    credit_number: 'CN-' + (941 + i),
    create_date: '2026-12-17',
    amount: usd(i ? 2500 : 5000),
    paid: usd(0),
    credit_type: 'credit',
    payment_status: 'unpaid',
    notes: 'Credit toward future work',
  })),
  otherIncomes: [
    {
      incomeid: 951,
      date: '2026-05-02',
      amount: usd(26000),
      category_name: 'in_person_sales',
      source: 'Spring art market',
      payment_type: 'Cash',
    },
    {
      incomeid: 952,
      date: '2026-10-19',
      amount: usd(18500),
      category_name: 'online_sales',
      source: 'Maple Studio print shop',
      payment_type: 'Bank Transfer',
    },
  ],
  invoiceProfiles: clients.map((client, i) => ({
    id: 961 + i,
    profileid: 961 + i,
    frequency: 'm',
    next_issue_date: '2026-12-28',
    numberRecurring: 12,
    occurrences_to_date: 0,
    ...documentFields(client, '2026-12-10', [
      ['Studio retainer', i ? 'Packaging updates' : 'Cover design support', 1, i ? 35000 : 45000],
    ]),
  })),
};
