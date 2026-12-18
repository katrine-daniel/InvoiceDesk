// End-to-end check of a running API against a seeded database (used by CI; also handy locally).
//
//   API_URL=http://localhost:4000 DEMO_PASSWORD=... node scripts/smoke-api.mjs
//
// Checks: docs are public, invoices need a token, the demo owner can sign in and sees exactly the seeded
// invoices, a newly registered business sees none of them, refresh tokens rotate and reuse is refused,
// customers and invoices can be created, numbered, edited, sent, cancelled and deleted in PostgreSQL, and a
// PDF bill can be uploaded, read, stored, reviewed, saved, downloaded and deleted, payments update the
// balance and status (and racing payments cannot overpay), and each reminder email is sent only once.
import { makePdf, sampleBillLines } from './sample-bill.mjs';

const base = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const demoPassword = process.env.DEMO_PASSWORD;
if (!demoPassword) throw new Error('Set DEMO_PASSWORD to the password the demo data was seeded with.');

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

function expect(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`,
  );
  if (!ok) process.exitCode = 1;
}

const docs = await call('GET', '/docs-json');
expect('OpenAPI docs are public', docs.status, 200);
expect('invoices need a token', (await call('GET', '/api/invoices/summary')).status, 401);

const demo = await call('POST', '/api/auth/login', {
  body: { email: 'owner@printnsign.example', password: demoPassword },
});
expect('demo owner signs in', demo.status, 200);
const demoToken = demo.body?.tokens?.accessToken;
const summary = await call('GET', '/api/invoices/summary', { token: demoToken });
expect('demo owner sees the seeded invoices', summary.body?.counts, {
  draft: 1,
  cancelled: 0,
  paid: 1,
  partially_paid: 2,
  due: 2,
  overdue: 1,
});
expect(
  'wrong password is refused',
  (
    await call('POST', '/api/auth/login', {
      body: { email: 'owner@printnsign.example', password: 'wrong-password-1' },
    })
  ).status,
  401,
);

const email = `smoke-${Date.now()}@example.com`;
const other = await call('POST', '/api/auth/register', {
  body: {
    businessName: 'Smoke Test Shop (demo)',
    stateCode: '07',
    name: 'Smoke Test',
    email,
    password: 'smoke-test-2026',
  },
});
expect('a new business registers', other.status, 201);
expect(
  'registering the same email again is refused',
  (
    await call('POST', '/api/auth/register', {
      body: { businessName: 'Copy (demo)', stateCode: '07', name: 'Copy', email, password: 'smoke-test-2026' },
    })
  ).status,
  409,
);
const otherToken = other.body?.tokens?.accessToken;
const otherInvoices = await call('GET', '/api/invoices', { token: otherToken });
expect('the new business sees none of the demo invoices', otherInvoices.body?.total, 0);
expect(
  'the new business profile',
  (await call('GET', '/api/business', { token: otherToken })).body?.name,
  'Smoke Test Shop (demo)',
);

const firstRefresh = other.body?.tokens?.refreshToken;
const rotated = await call('POST', '/api/auth/refresh', { body: { refreshToken: firstRefresh } });
expect('a refresh token gives a new pair', rotated.status, 200);
expect(
  'a used refresh token is refused',
  (await call('POST', '/api/auth/refresh', { body: { refreshToken: firstRefresh } })).status,
  401,
);
expect(
  'reuse revokes the newer token too',
  (
    await call('POST', '/api/auth/refresh', {
      body: { refreshToken: rotated.body?.refreshToken },
    })
  ).status,
  401,
);

expect(
  'a viewer cannot change the business',
  await (async () => {
    const added = await call('POST', '/api/users', {
      token: demoToken,
      body: { name: 'Smoke Viewer', email: `viewer-${email}`, password: 'smoke-test-2026', role: 'viewer' },
    });
    if (added.status !== 201) return `add user: ${added.status}`;
    const viewer = await call('POST', '/api/auth/login', {
      body: { email: `viewer-${email}`, password: 'smoke-test-2026' },
    });
    return (await call('PATCH', '/api/business', { token: viewer.body?.tokens?.accessToken, body: { name: 'x' } }))
      .status;
  })(),
  403,
);

const logout = await call('POST', '/api/auth/logout', { body: { refreshToken: demo.body?.tokens?.refreshToken } });
expect('logout', logout.status, 204);
expect(
  'a signed-out refresh token is refused',
  (
    await call('POST', '/api/auth/refresh', {
      body: { refreshToken: demo.body?.tokens?.refreshToken },
    })
  ).status,
  401,
);

// Customers and invoices against the real database (the demo business numbers its invoices PNS-0001...).
const customer = await call('POST', '/api/customers', {
  token: demoToken,
  body: { name: 'Smoke Customer (demo)', stateCode: '07', email: 'smoke@example.com' },
});
expect('a customer is created', customer.status, 201);
const customerId = customer.body?.id;
const items = [
  { description: 'Smoke banner', quantity: 2.5, unitPrice: 40_000, gstRate: 18, discount: 5_000 },
  { description: 'Smoke design', quantity: 1, unitPrice: 30_000, gstRate: 12 },
];
const created = await call('POST', '/api/invoices', {
  token: demoToken,
  body: { customerId, issueDate: '2026-12-16', dueDate: '2026-12-31', items },
});
expect('an invoice is created with the next demo number', [created.status, created.body?.number], [201, 'PNS-0008']);
// 2.5 × ₹400 − ₹50 = ₹950 at 18% IGST + ₹300 at 12% IGST: taxable ₹1,250, IGST ₹207, total ₹1,457
expect('an inter-state invoice charges IGST on discounted items', created.body?.totals, {
  subtotal: 130_000,
  discount: 5_000,
  taxable: 125_000,
  cgst: 0,
  sgst: 0,
  igst: 20_700,
  total: 145_700,
});
const invoiceId = created.body?.id;
const edited = await call('PATCH', `/api/invoices/${invoiceId}`, {
  token: demoToken,
  body: { notes: 'Smoke note', items: [items[1]] },
});
expect('a draft is edited and its items replaced', [edited.status, edited.body?.items?.length], [200, 1]);
const sent = await call('POST', `/api/invoices/${invoiceId}/send`, { token: demoToken });
expect('a draft is sent', [sent.status, sent.body?.state], [200, 'sent']);
expect(
  'a sent invoice cannot be edited',
  (await call('PATCH', `/api/invoices/${invoiceId}`, { token: demoToken, body: { notes: 'x' } })).status,
  409,
);
expect(
  'a customer with invoices cannot be deleted',
  (await call('DELETE', `/api/customers/${customerId}`, { token: demoToken })).status,
  409,
);
const search = await call('GET', '/api/invoices?search=smoke%20customer', { token: demoToken });
expect(
  'search finds the invoice by customer name',
  search.body?.data?.map((i) => i.number),
  ['PNS-0008'],
);
const paged = await call('GET', '/api/invoices?pageSize=3&page=3&sort=number&order=asc', { token: demoToken });
expect('the invoice list is paged', [paged.body?.total, paged.body?.totalPages, paged.body?.data?.length], [8, 3, 2]);
expect(
  'another business cannot read the invoice',
  (await call('GET', `/api/invoices/${invoiceId}`, { token: otherToken })).status,
  404,
);
const cancelled = await call('POST', `/api/invoices/${invoiceId}/cancel`, { token: demoToken });
expect('a sent invoice is cancelled', [cancelled.status, cancelled.body?.status], [200, 'cancelled']);

const burst = await Promise.all(
  Array.from({ length: 5 }, () =>
    call('POST', '/api/invoices', {
      token: demoToken,
      body: { customerId, issueDate: '2026-12-16', dueDate: '2026-12-31', items: [items[1]] },
    }),
  ),
);
expect(
  'invoices created at the same moment get distinct, consecutive numbers',
  burst.map((r) => r.body?.number).sort(),
  ['PNS-0009', 'PNS-0010', 'PNS-0011', 'PNS-0012', 'PNS-0013'],
);
const deletions = await Promise.all(
  burst.map((r) => call('DELETE', `/api/invoices/${r.body?.id}`, { token: demoToken })),
);
expect(
  'drafts are deleted',
  deletions.map((r) => r.status),
  [204, 204, 204, 204, 204],
);
const spare = await call('POST', '/api/customers', {
  token: demoToken,
  body: { name: 'Spare (demo)', stateCode: '06' },
});
expect(
  'a customer without invoices is deleted',
  (await call('DELETE', `/api/customers/${spare.body?.id}`, { token: demoToken })).status,
  204,
);

// Purchase bills: upload a PDF, check what was read, save it, fetch the PDF back, refuse duplicates.
async function uploadBill(token, bytes, type = 'application/pdf') {
  const form = new FormData();
  form.set('file', new Blob([bytes], { type }), 'smoke-bill.pdf');
  const res = await fetch(`${base}/api/bills/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return { status: res.status, body: await res.json() };
}
const pdf = makePdf([...sampleBillLines, `Smoke run ${Date.now()}`]);
const bill = await uploadBill(demoToken, pdf);
expect(
  'a PDF bill is uploaded and read',
  [
    bill.status,
    bill.body?.status,
    bill.body?.billNumber,
    bill.body?.billDate,
    bill.body?.total,
    bill.body?.extraction?.missing,
  ],
  [201, 'needs_review', 'SPM/26-27/0142', '2026-12-05', 1_180_000, []],
);
expect('the same PDF is refused the second time', (await uploadBill(demoToken, pdf)).status, 409);
expect('a file that is not a PDF is refused', (await uploadBill(demoToken, Buffer.from('not a pdf'))).status, 415);
const savedBill = await call('PUT', `/api/bills/${bill.body?.id}`, {
  token: demoToken,
  body: {
    vendorName: bill.body?.vendorName,
    vendorGstin: bill.body?.vendorGstin,
    billNumber: bill.body?.billNumber,
    billDate: bill.body?.billDate,
    taxable: bill.body?.taxable,
    cgst: bill.body?.cgst,
    sgst: bill.body?.sgst,
    total: bill.body?.total,
  },
});
expect('the checked bill is saved', [savedBill.status, savedBill.body?.status], [200, 'saved']);
const download = await fetch(`${base}/api/bills/${bill.body?.id}/document`, {
  headers: { Authorization: `Bearer ${demoToken}` },
});
const downloaded = Buffer.from(await download.arrayBuffer());
expect(
  'the stored PDF comes back unchanged',
  [download.status, download.headers.get('content-type'), Buffer.compare(downloaded, pdf)],
  [200, 'application/pdf', 0],
);
expect(
  'another business cannot read the bill',
  (await call('GET', `/api/bills/${bill.body?.id}/document`, { token: otherToken })).status,
  404,
);
const savedList = await call('GET', '/api/bills?status=saved', { token: demoToken });
expect('saved bills are listed', savedList.body?.data?.[0]?.id, bill.body?.id);
expect('a bill is deleted', (await call('DELETE', `/api/bills/${bill.body?.id}`, { token: demoToken })).status, 204);

// Payments: part and full payments change the status at once; overpayments and racing payments are refused.
const todayIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (days) => {
  const d = new Date(`${todayIndia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const toPay = await call('POST', '/api/invoices', {
  token: demoToken,
  // ₹300 at 12% IGST = ₹336, due in 20 days (not yet in the reminder window).
  body: { customerId, issueDate: shift(-10), dueDate: shift(20), items: [items[1]] },
});
const payId = toPay.body?.id;
await call('POST', `/api/invoices/${payId}/send`, { token: demoToken });
const pay = (amount, token = demoToken) =>
  call('POST', `/api/invoices/${payId}/payments`, {
    token,
    body: { date: todayIndia, amount, method: 'upi', reference: 'SMOKE-UTR' },
  });
const part = await pay(13_600);
expect(
  'a part payment is recorded',
  [part.status, part.body?.status, part.body?.balanceDue],
  [201, 'partially_paid', 20_000],
);
expect('more than the balance is refused', (await pay(20_001)).status, 400);
expect('another business cannot pay the invoice', (await pay(100, otherToken)).status, 404);
const race = await Promise.all([pay(20_000), pay(20_000)]);
expect(
  'two payments of the whole balance at the same moment: only one is recorded',
  race.map((r) => r.status).sort(),
  [201, 409],
);
const history = await call('GET', `/api/invoices/${payId}/payments`, { token: demoToken });
expect(
  'the history shows both payments with the running balance',
  history.body?.payments?.map((p) => [p.amount, p.balanceAfter]),
  [
    [13_600, 20_000],
    [20_000, 0],
  ],
);
expect('the invoice is paid', (await call('GET', `/api/invoices/${payId}`, { token: demoToken })).body?.status, 'paid');
const removed = await call('DELETE', `/api/invoices/${payId}/payments/${history.body?.payments?.[1]?.id}`, {
  token: demoToken,
});
expect('removing a payment reopens the balance', [removed.status, removed.body?.status], [200, 'partially_paid']);

// Reminders: of the seeded invoices, PNS-0003 is due today (customer has an email) and PNS-0002 is overdue
// (customer has none). The emails go to the API log in CI.
const preview = await call('GET', '/api/reminders/preview', { token: demoToken });
expect(
  'the preview lists the due and overdue invoices',
  preview.body?.map((p) => [p.invoiceNumber, p.step.kind, p.skip]),
  [
    ['PNS-0002', 'overdue', 'no_email'],
    ['PNS-0003', 'due_today', null],
  ],
);
const run = await call('POST', '/api/reminders/run', { token: demoToken });
expect('the run sends one reminder and skips one', [run.status, run.body?.sent, run.body?.skipped], [200, 1, 1]);
const rerun = await call('POST', '/api/reminders/run', { token: demoToken });
expect('a second run the same day sends nothing again', [rerun.body?.sent, rerun.body?.skipped], [0, 2]);
const sentReminders = await call('GET', '/api/reminders', { token: demoToken });
expect(
  'the reminder is listed as sent',
  sentReminders.body?.data?.map((r) => [r.invoiceNumber, r.status, r.recipient]),
  [['PNS-0003', 'sent', 'billing@delhibakers.example']],
);
expect(
  'another business sees no reminders',
  (await call('GET', '/api/reminders', { token: otherToken })).body?.total,
  0,
);
