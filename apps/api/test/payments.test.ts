import { todayIn } from '@invoicedesk/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };
let invoiceId: string;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** `n` days from today (India), as YYYY-MM-DD: payments may not be dated in the future. */
function day(n: number): string {
  const d = new Date(`${todayIn()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ₹1,000 at 18% → ₹1,180 (118,000 paise).
const items = [{ description: 'Wedding sherwani alteration', quantity: 1, unitPrice: 100_000, gstRate: 18 }];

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

const pay = (body: object, auth = owner, id = invoiceId) =>
  t.http().post(`/api/invoices/${id}/payments`).set(auth).send(body);

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
  invoiceId = await newInvoice();
});

afterEach(async () => {
  await t.app.close();
});

describe('recording payments', () => {
  it('records a part payment and then the rest, updating balance and status', async () => {
    const first = await pay({ date: day(-5), amount: 50_000, method: 'upi', reference: 'UTR-001' }).expect(201);
    expect(first.body).toMatchObject({
      invoiceId,
      invoiceNumber: 'INV-0001',
      status: 'partially_paid',
      total: 118_000,
      amountPaid: 50_000,
      balanceDue: 68_000,
    });
    expect(first.body.payments[0]).toMatchObject({
      amount: 50_000,
      method: 'upi',
      reference: 'UTR-001',
      recordedBy: 'Asha',
      balanceAfter: 68_000,
    });

    const second = await pay({ date: day(0), amount: 68_000, method: 'cash' }).expect(201);
    expect(second.body).toMatchObject({ status: 'paid', amountPaid: 118_000, balanceDue: 0 });
    expect(second.body.payments.map((p: { balanceAfter: number }) => p.balanceAfter)).toEqual([68_000, 0]);

    const invoice = await t.http().get(`/api/invoices/${invoiceId}`).set(owner).expect(200);
    expect(invoice.body).toMatchObject({ status: 'paid', amountPaid: 118_000, balanceDue: 0 });
    const list = await t.http().get('/api/invoices?status=paid').set(owner).expect(200);
    expect(list.body.total).toBe(1);
  });

  it('shows the history oldest first', async () => {
    await pay({ date: day(-1), amount: 10_000, method: 'cash' }).expect(201);
    await pay({ date: day(-3), amount: 20_000, method: 'cheque', reference: '000123' }).expect(201);
    const res = await t.http().get(`/api/invoices/${invoiceId}/payments`).set(owner).expect(200);
    expect(res.body.payments.map((p: { amount: number; balanceAfter: number }) => [p.amount, p.balanceAfter])).toEqual([
      [20_000, 98_000],
      [10_000, 88_000],
    ]);
  });

  it('refuses more than the balance due', async () => {
    await pay({ date: day(0), amount: 100_000, method: 'upi' }).expect(201);
    const res = await pay({ date: day(0), amount: 18_001, method: 'upi' }).expect(400);
    expect(res.body.errors).toEqual({ amount: 'That is more than the balance due of ₹180.00' });
    await pay({ date: day(0), amount: 18_000, method: 'upi' }).expect(201);
    const paid = await pay({ date: day(0), amount: 1, method: 'upi' }).expect(409);
    expect(paid.body.message).toBe('This invoice is already paid in full');
  });

  it('refuses dates in the future or before the invoice, and invalid fields', async () => {
    expect((await pay({ date: day(1), amount: 100, method: 'upi' }).expect(400)).body.errors).toEqual({
      date: 'The payment date cannot be in the future',
    });
    expect((await pay({ date: day(-21), amount: 100, method: 'upi' }).expect(400)).body.errors.date).toMatch(
      /before the invoice date/,
    );
    const bad = await pay({ date: 'yesterday', amount: -5, method: 'barter' }).expect(400);
    expect(Object.keys(bad.body.errors).sort()).toEqual(['amount', 'date', 'method']);
  });

  it('only takes payments on sent invoices', async () => {
    const draft = await newInvoice(false);
    expect((await pay({ date: day(0), amount: 100, method: 'upi' }, owner, draft).expect(409)).body.message).toMatch(
      /Mark the invoice as sent/,
    );
    await t.http().post(`/api/invoices/${draft}/cancel`).set(owner).expect(200);
    await pay({ date: day(0), amount: 100, method: 'upi' }, owner, draft).expect(409);
  });

  it('keeps a paid invoice from being cancelled', async () => {
    await pay({ date: day(0), amount: 1_000, method: 'upi' }).expect(201);
    await t.http().post(`/api/invoices/${invoiceId}/cancel`).set(owner).expect(409);
  });

  it('lets the owner remove a mistaken payment, which reopens the balance', async () => {
    const res = await pay({ date: day(0), amount: 118_000, method: 'upi' }).expect(201);
    const paymentId = res.body.payments[0].id;
    const after = await t.http().delete(`/api/invoices/${invoiceId}/payments/${paymentId}`).set(owner).expect(200);
    expect(after.body).toMatchObject({ status: 'due', amountPaid: 0, balanceDue: 118_000, payments: [] });
    await t.http().delete(`/api/invoices/${invoiceId}/payments/${paymentId}`).set(owner).expect(404);
  });
});

describe('payment access', () => {
  it('limits recording to owners and accountants, and removing to owners', async () => {
    const login = async (role: 'viewer' | 'accountant') => {
      const email = `${role}@example.com`;
      await t
        .http()
        .post('/api/users')
        .set(owner)
        .send({ name: role, email, password: 'ledger-2026', role })
        .expect(201);
      const res = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
      return bearer(res.body.tokens.accessToken);
    };
    const viewer = await login('viewer');
    const accountant = await login('accountant');

    await pay({ date: day(0), amount: 100, method: 'upi' }, viewer).expect(403);
    const res = await pay({ date: day(0), amount: 100, method: 'upi' }, accountant).expect(201);
    expect(res.body.payments[0].recordedBy).toBe('accountant');
    await t.http().get(`/api/invoices/${invoiceId}/payments`).set(viewer).expect(200);
    await t.http().delete(`/api/invoices/${invoiceId}/payments/${res.body.payments[0].id}`).set(accountant).expect(403);
  });

  it('keeps businesses apart', async () => {
    await pay({ date: day(0), amount: 100, method: 'upi' }, other).expect(404);
    await t.http().get(`/api/invoices/${invoiceId}/payments`).set(other).expect(404);
    const mine = await pay({ date: day(0), amount: 100, method: 'upi' }).expect(201);
    await t.http().delete(`/api/invoices/${invoiceId}/payments/${mine.body.payments[0].id}`).set(other).expect(404);
    await t.http().get(`/api/invoices/${invoiceId}/payments`).expect(401);
  });
});
