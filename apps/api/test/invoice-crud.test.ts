import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };
/** A customer in the business's own state (Maharashtra, 27) and one in Delhi (07). */
let local: string;
let delhi: string;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const items = [
  // 2 × ₹500 less ₹100 = ₹900 at 18% → ₹1,062
  { description: 'Blouse stitching', quantity: 2, unitPrice: 50_000, gstRate: 18, discount: 10_000 },
  // 1.5 m × ₹200 = ₹300 at 5% → ₹315
  { description: 'Lining (m)', quantity: 1.5, unitPrice: 20_000, gstRate: 5 },
];
const draft = () => ({ customerId: local, issueDate: '2026-12-16', dueDate: '2026-12-31', items });

function createInvoice(body: object = draft(), auth = owner) {
  return t.http().post('/api/invoices').set(auth).send(body);
}

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
  const customer = async (name: string, stateCode: string) =>
    (await t.http().post('/api/customers').set(owner).send({ name, stateCode }).expect(201)).body.id as string;
  local = await customer('Patil Boutique', '27');
  delhi = await customer('Delhi Fabrics', '07');
});

afterEach(async () => {
  await t.app.close();
});

describe('creating invoices', () => {
  it('creates a numbered draft with per-item tax and totals', async () => {
    const res = await createInvoice().expect(201);
    expect(res.body).toMatchObject({
      number: 'INV-0001',
      state: 'draft',
      status: 'draft',
      supplyType: 'intra_state',
      customerName: 'Patil Boutique',
      customer: { id: local, stateCode: '27' },
      balanceDue: 0,
      totals: { subtotal: 130_000, discount: 10_000, taxable: 120_000, cgst: 8_850, sgst: 8_850, total: 137_700 },
    });
    expect(
      res.body.items.map((i: { position: number; totals: { total: number } }) => [i.position, i.totals.total]),
    ).toEqual([
      [1, 106_200],
      [2, 31_500],
    ]);
  });

  it('charges IGST to a customer in another state', async () => {
    const res = await createInvoice({ ...draft(), customerId: delhi }).expect(201);
    expect(res.body.supplyType).toBe('inter_state');
    expect(res.body.totals).toMatchObject({ cgst: 0, sgst: 0, igst: 17_700 });
  });

  it('numbers invoices per business, one after another', async () => {
    await createInvoice().expect(201);
    expect((await createInvoice().expect(201)).body.number).toBe('INV-0002');
    await t.http().patch('/api/business').set(owner).send({ invoicePrefix: 'at/26' }).expect(200);
    expect((await createInvoice().expect(201)).body.number).toBe('AT/26-0003');

    const otherCustomer = await t.http().post('/api/customers').set(other).send({ name: 'X', stateCode: '27' });
    const theirs = await createInvoice({ ...draft(), customerId: otherCustomer.body.id }, other).expect(201);
    expect(theirs.body.number).toBe('INV-0001');
  });

  it('refuses bad input and customers of another business', async () => {
    const bad = await createInvoice({ ...draft(), items: [{ ...items[0], gstRate: 15 }], dueDate: '2026-12-01' });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.errors).sort()).toEqual(['dueDate', 'items.0.gstRate']);
    const theirCustomer = await t.http().post('/api/customers').set(other).send({ name: 'X', stateCode: '27' });
    const res = await createInvoice({ ...draft(), customerId: theirCustomer.body.id }).expect(400);
    expect(res.body.errors).toHaveProperty('customerId');
  });
});

describe('the invoice lifecycle', () => {
  it('edits a draft, sends it, and then refuses edits and deletion', async () => {
    const { body } = await createInvoice().expect(201);
    const edited = await t
      .http()
      .patch(`/api/invoices/${body.id}`)
      .set(owner)
      .send({ customerId: delhi, notes: 'Deliver by Friday', items: [items[1]] })
      .expect(200);
    expect(edited.body).toMatchObject({
      customerName: 'Delhi Fabrics',
      supplyType: 'inter_state',
      notes: 'Deliver by Friday',
      totals: { total: 31_500, igst: 1_500 },
    });
    expect(edited.body.items).toHaveLength(1);

    const sent = await t.http().post(`/api/invoices/${body.id}/send`).set(owner).expect(200);
    expect(sent.body).toMatchObject({ state: 'sent', balanceDue: 31_500 });
    // Asked for a day before the due date, so the check does not depend on when the tests run.
    const due = await t.http().get(`/api/invoices/${body.id}?today=2026-12-20`).set(owner).expect(200);
    expect(due.body.status).toBe('due');

    await t.http().patch(`/api/invoices/${body.id}`).set(owner).send({ notes: 'x' }).expect(409);
    await t.http().post(`/api/invoices/${body.id}/send`).set(owner).expect(409);
    await t.http().delete(`/api/invoices/${body.id}`).set(owner).expect(409);
  });

  it('checks the due date against the stored invoice date on partial edits', async () => {
    const { body } = await createInvoice().expect(201);
    const res = await t.http().patch(`/api/invoices/${body.id}`).set(owner).send({ dueDate: '2026-12-01' }).expect(400);
    expect(res.body.errors).toHaveProperty('dueDate');
  });

  it('shows a sent invoice as overdue after its due date', async () => {
    const { body } = await createInvoice().expect(201);
    await t.http().post(`/api/invoices/${body.id}/send`).set(owner).expect(200);
    const res = await t.http().get(`/api/invoices/${body.id}?today=2027-01-05`).set(owner).expect(200);
    expect(res.body).toMatchObject({ status: 'overdue', daysOverdue: 5 });
  });

  it('cancels a sent invoice but not one with payments', async () => {
    const { body } = await createInvoice().expect(201);
    await t.http().post(`/api/invoices/${body.id}/send`).set(owner).expect(200);
    const cancelled = await t.http().post(`/api/invoices/${body.id}/cancel`).set(owner).expect(200);
    expect(cancelled.body).toMatchObject({ state: 'cancelled', status: 'cancelled', balanceDue: 0 });
    await t.http().post(`/api/invoices/${body.id}/cancel`).set(owner).expect(409);

    const paid = (await createInvoice().expect(201)).body;
    await t.http().post(`/api/invoices/${paid.id}/send`).set(owner).expect(200);
    const businessId = [...t.invoices.keys()][0]!;
    t.invoices
      .get(businessId)!
      .find((i) => i.id === paid.id)!
      .payments.push({ date: '2026-12-20', amount: 10_000 });
    await t.http().post(`/api/invoices/${paid.id}/cancel`).set(owner).expect(409);
  });

  it('deletes drafts', async () => {
    const { body } = await createInvoice().expect(201);
    await t.http().delete(`/api/invoices/${body.id}`).set(owner).expect(204);
    await t.http().get(`/api/invoices/${body.id}`).set(owner).expect(404);
  });
});

describe('access', () => {
  it("never shows or changes another business's invoices", async () => {
    const { body } = await createInvoice().expect(201);
    await t.http().get(`/api/invoices/${body.id}`).set(other).expect(404);
    await t.http().patch(`/api/invoices/${body.id}`).set(other).send({ notes: 'x' }).expect(404);
    await t.http().post(`/api/invoices/${body.id}/send`).set(other).expect(404);
    await t.http().post(`/api/invoices/${body.id}/cancel`).set(other).expect(404);
    await t.http().delete(`/api/invoices/${body.id}`).set(other).expect(404);
    expect((await t.http().get('/api/invoices').set(other).expect(200)).body.total).toBe(0);
  });

  it('lets viewers read but not write', async () => {
    await t
      .http()
      .post('/api/users')
      .set(owner)
      .send({ name: 'V', email: 'v@example.com', password: 'ledger-2026', role: 'viewer' })
      .expect(201);
    const login = await t.http().post('/api/auth/login').send({ email: 'v@example.com', password: 'ledger-2026' });
    const viewer = bearer(login.body.tokens.accessToken);
    const { body } = await createInvoice().expect(201);
    await t.http().get(`/api/invoices/${body.id}`).set(viewer).expect(200);
    await createInvoice(draft(), viewer).expect(403);
    await t.http().post(`/api/invoices/${body.id}/send`).set(viewer).expect(403);
    await t.http().delete(`/api/invoices/${body.id}`).set(viewer).expect(403);
  });
});

describe('listing', () => {
  it('searches, filters by customer and status, and pages', async () => {
    for (let i = 0; i < 3; i += 1) await createInvoice().expect(201);
    const toDelhi = (await createInvoice({ ...draft(), customerId: delhi, issueDate: '2026-12-20' }).expect(201)).body;
    await t.http().post(`/api/invoices/${toDelhi.id}/send`).set(owner).expect(200);

    const page = await t.http().get('/api/invoices?pageSize=2&page=2&sort=number&order=asc').set(owner).expect(200);
    expect(page.body).toMatchObject({ total: 4, totalPages: 2 });
    expect(page.body.data.map((i: { number: string }) => i.number)).toEqual(['INV-0003', 'INV-0004']);

    const search = await t.http().get('/api/invoices?search=delhi').set(owner).expect(200);
    expect(search.body.data.map((i: { number: string }) => i.number)).toEqual(['INV-0004']);
    const byCustomer = await t.http().get(`/api/invoices?customerId=${local}`).set(owner).expect(200);
    expect(byCustomer.body.total).toBe(3);
    const due = await t.http().get('/api/invoices?status=due&today=2026-12-20').set(owner).expect(200);
    expect(due.body.data.map((i: { number: string }) => i.number)).toEqual(['INV-0004']);
    const dated = await t.http().get('/api/invoices?from=2026-12-17').set(owner).expect(200);
    expect(dated.body.total).toBe(1);
    await t.http().get('/api/invoices?sort=customer').set(owner).expect(400);
  });
});
