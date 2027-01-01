import { todayIn } from '@invoicedesk/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };
let invoiceId: string;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** `n` days from today (India), as YYYY-MM-DD: credit notes may not be dated in the future. */
function day(n: number): string {
  const d = new Date(`${todayIn()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ₹1,000 at 18% and ₹500 at 5%, within Maharashtra: 118,000 + 52,500 = 170,500 paise.
const items = [
  { description: 'Sherwani alteration', quantity: 1, unitPrice: 100_000, gstRate: 18 },
  { description: 'Fabric', quantity: 1, unitPrice: 50_000, gstRate: 5 },
];

async function newInvoice(send = true): Promise<string> {
  const customer = await t.http().post('/api/customers').set(owner).send({ name: 'Patil Boutique', stateCode: '27' });
  const created = await t
    .http()
    .post('/api/invoices')
    .set(owner)
    .send({ customerId: customer.body.id, issueDate: day(-20), dueDate: day(10), items })
    .expect(201);
  if (send) await t.http().post(`/api/invoices/${created.body.id}/send`).set(owner).expect(200);
  return created.body.id;
}

const line = (amount: number, gstRate = 18) => ({ description: 'Returned', amount, gstRate });
const credit = (body: object, auth = owner, id = invoiceId) =>
  t.http().post(`/api/invoices/${id}/credit-notes`).set(auth).send(body);

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
  invoiceId = await newInvoice();
});

afterEach(async () => {
  await t.app.close();
});

describe('issuing credit notes', () => {
  it('issues numbered credit notes that lower the balance everywhere', async () => {
    const first = await credit({ date: day(-5), reason: 'Alteration redone free', items: [line(20_000)] }).expect(201);
    expect(first.body).toMatchObject({
      invoiceId,
      invoiceNumber: 'INV-0001',
      status: 'due',
      total: 170_500,
      credited: 23_600,
      amountPaid: 0,
      balanceDue: 146_900,
    });
    expect(first.body.creditNotes[0]).toMatchObject({
      number: 'CN-0001',
      reason: 'Alteration redone free',
      createdBy: 'Asha',
      totals: { taxable: 20_000, cgst: 1_800, sgst: 1_800, igst: 0, total: 23_600 },
    });
    expect(first.body.creditNotes[0].items[0].totals.total).toBe(23_600);

    const second = await credit({ date: day(0), reason: 'Fabric returned', items: [line(10_000, 5)] }).expect(201);
    expect(second.body.creditNotes.map((n: { number: string }) => n.number)).toEqual(['CN-0001', 'CN-0002']);
    expect(second.body.balanceDue).toBe(146_900 - 10_500);

    const invoice = await t.http().get(`/api/invoices/${invoiceId}`).set(owner).expect(200);
    expect(invoice.body).toMatchObject({ credited: 34_100, balanceDue: 136_400 });
    const payments = await t.http().get(`/api/invoices/${invoiceId}/payments`).set(owner).expect(200);
    expect(payments.body).toMatchObject({ credited: 34_100, balanceDue: 136_400 });
    const summary = await t.http().get('/api/invoices/summary').set(owner).expect(200);
    expect(summary.body.outstanding).toBe(136_400);
  });

  it('settles the invoice once payments and credit notes cover it', async () => {
    await t
      .http()
      .post(`/api/invoices/${invoiceId}/payments`)
      .set(owner)
      .send({ date: day(-2), amount: 111_500, method: 'upi' })
      .expect(201);
    // ₹500 at 18% and ₹500 at 5%: 59,000 + 52,500 = 111,500 would be too much; ₹500 at 18% is exactly the rest.
    await credit({ date: day(-1), reason: 'Too much', items: [line(50_000), line(50_000, 5)] }).expect(400);
    const res = await credit({ date: day(-1), reason: 'Discount agreed', items: [line(50_000)] }).expect(201);
    expect(res.body).toMatchObject({ status: 'paid', balanceDue: 0 });
    const again = await credit({ date: day(0), reason: 'More', items: [line(100)] }).expect(409);
    expect(again.body.message).toMatch(/nothing left to credit/);
    await t
      .http()
      .post(`/api/invoices/${invoiceId}/payments`)
      .set(owner)
      .send({ date: day(0), amount: 1, method: 'cash' })
      .expect(409);
  });

  it('refuses rates not on the invoice, too much at a rate, bad dates and bad fields', async () => {
    const res = await credit({ date: day(0), reason: 'x', items: [line(100, 12)] }).expect(400);
    expect(res.body.errors).toEqual({ items: 'The invoice has no items at 12% GST' });
    const tooMuch = await credit({ date: day(0), reason: 'x', items: [line(50_001, 5)] }).expect(400);
    expect(tooMuch.body.errors.items).toMatch(/₹500.00 left before GST on the 5% items/);
    const early = await credit({ date: day(-21), reason: 'x', items: [line(100)] }).expect(400);
    expect(early.body.errors).toEqual({ date: 'The credit note date cannot be before the invoice date' });
    await credit({ date: day(1), reason: 'x', items: [line(100)] }).expect(400);
    const invalid = await credit({ date: day(0), reason: '', items: [] }).expect(400);
    expect(Object.keys(invalid.body.errors).sort()).toEqual(['items', 'reason']);
    expect(t.creditNotes.records.size).toBe(0);
  });

  it('only credits sent invoices, and keeps credited invoices from being cancelled', async () => {
    const draft = await newInvoice(false);
    const res = await credit({ date: day(0), reason: 'x', items: [line(100)] }, owner, draft).expect(409);
    expect(res.body.message).toMatch(/send the invoice/);

    await credit({ date: day(0), reason: 'Returned', items: [line(100)] }).expect(201);
    const cancel = await t.http().post(`/api/invoices/${invoiceId}/cancel`).set(owner).expect(409);
    expect(cancel.body.message).toMatch(/credit notes/);
  });

  it('counts credit notes in the GST report and the customer statement', async () => {
    await credit({ date: day(0), reason: 'Returned', items: [line(10_000)] }).expect(201);
    const report = await t
      .http()
      .get(`/api/reports/gst?from=${day(-30)}&to=${day(0)}`)
      .set(owner)
      .expect(200);
    expect(report.body.credits).toMatchObject({ count: 1, taxable: 10_000, cgst: 900, sgst: 900 });
    expect(report.body.credits.notes[0]).toMatchObject({ number: 'CN-0001', invoiceNumber: 'INV-0001' });
    // Output tax 9,000 + 1,250 per head, less 900.
    expect(report.body.netTax).toMatchObject({ cgst: 9_350, sgst: 9_350 });

    const invoice = await t.http().get(`/api/invoices/${invoiceId}`).set(owner).expect(200);
    const statement = await t
      .http()
      .get(`/api/customers/${invoice.body.customer.id}/statement?from=${day(-30)}&to=${day(0)}`)
      .set(owner)
      .expect(200);
    expect(statement.body).toMatchObject({ totalCredited: 11_800, closingBalance: 170_500 - 11_800 });
    expect(statement.body.entries.map((e: { kind: string }) => e.kind)).toEqual(['invoice', 'credit_note']);

    const pdf = await t
      .http()
      .get(`/api/customers/${invoice.body.customer.id}/statement/pdf?from=${day(-30)}&to=${day(0)}`)
      .set(owner)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const text = (pdf.body as Buffer).toString('latin1');
    expect(text).toContain('(Credit note CN-0001 on INV-0001)');
    expect(text).toContain('(Credit notes in the period)');
  });
});

describe('credit note access', () => {
  it('lets owners and accountants issue, viewers only read, and hides other businesses', async () => {
    const email = 'viewer@example.com';
    await t
      .http()
      .post('/api/users')
      .set(owner)
      .send({ name: 'viewer', email, password: 'ledger-2026', role: 'viewer' })
      .expect(201);
    const login = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
    const viewer = bearer(login.body.tokens.accessToken);

    await credit({ date: day(0), reason: 'x', items: [line(100)] }, viewer).expect(403);
    await credit({ date: day(0), reason: 'x', items: [line(100)] }).expect(201);
    const list = await t.http().get(`/api/invoices/${invoiceId}/credit-notes`).set(viewer).expect(200);
    expect(list.body.creditNotes).toHaveLength(1);

    await t.http().get(`/api/invoices/${invoiceId}/credit-notes`).set(other).expect(404);
    await credit({ date: day(0), reason: 'x', items: [line(100)] }, other).expect(404);
    await t.http().get(`/api/invoices/${invoiceId}/credit-notes`).expect(401);
  });
});
