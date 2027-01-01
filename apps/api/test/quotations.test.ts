import { todayIn } from '@invoicedesk/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };
let maharashtra: string;
let delhi: string;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** `n` days from today (India), as YYYY-MM-DD. */
function day(n: number): string {
  const d = new Date(`${todayIn()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ₹1,000 at 18% less ₹100, and two at ₹250 at 5%: 900 + 162 + 500 + 25 = ₹1,587.
const items = [
  { description: 'Shop sign', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 10_000 },
  { description: 'Brackets', quantity: 2, unitPrice: 25_000, gstRate: 5 },
];

const draft = (over: object = {}) => ({
  customerId: maharashtra,
  issueDate: day(0),
  validUntil: day(30),
  items,
  ...over,
});
const create = (body: object, auth = owner) => t.http().post('/api/quotations').set(auth).send(body);
const act = (id: string, action: string, auth = owner) =>
  t.http().post(`/api/quotations/${id}/${action}`).set(auth).send();

beforeEach(async () => {
  t = await createTestApp();
  // The business is registered in Maharashtra (27).
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
  maharashtra = (await t.http().post('/api/customers').set(owner).send({ name: 'Patil Boutique', stateCode: '27' }))
    .body.id;
  delhi = (await t.http().post('/api/customers').set(owner).send({ name: 'Kapoor & Sons', stateCode: '07' })).body.id;
});

afterEach(async () => {
  await t.app.close();
});

describe('quotations', () => {
  it('creates numbered drafts with GST worked out from the customer state', async () => {
    const first = await create(draft({ notes: 'Fitting included' })).expect(201);
    expect(first.body).toMatchObject({
      number: 'QUO-0001',
      state: 'draft',
      status: 'draft',
      supplyType: 'intra_state',
      customer: { name: 'Patil Boutique' },
      notes: 'Fitting included',
      totals: { taxable: 140_000, cgst: 9_350, sgst: 9_350, igst: 0, total: 158_700 },
      invoiceId: null,
    });
    expect(first.body.items[0]).toMatchObject({ position: 1, totals: { taxable: 90_000 } });
    const second = await create(draft({ customerId: delhi })).expect(201);
    expect(second.body).toMatchObject({ number: 'QUO-0002', supplyType: 'inter_state', totals: { igst: 18_700 } });
  });

  it('edits drafts only, and checks the validity date', async () => {
    const { body } = await create(draft()).expect(201);
    const edited = await t
      .http()
      .patch(`/api/quotations/${body.id}`)
      .set(owner)
      .send({ customerId: delhi, items: [items[1]] })
      .expect(200);
    expect(edited.body).toMatchObject({ supplyType: 'inter_state', totals: { total: 52_500 } });
    const bad = await t
      .http()
      .patch(`/api/quotations/${body.id}`)
      .set(owner)
      .send({ validUntil: day(-1) })
      .expect(400);
    expect(bad.body.errors).toEqual({ validUntil: 'The quotation cannot expire before its date' });
    await act(body.id, 'send').expect(200);
    const locked = await t.http().patch(`/api/quotations/${body.id}`).set(owner).send({ notes: 'x' }).expect(409);
    expect(locked.body.message).toBe('A quotation that is sent cannot be edited');
    await t.http().delete(`/api/quotations/${body.id}`).set(owner).expect(409);
  });

  it('moves through sent and accepted, then converts once into a draft invoice', async () => {
    const { body } = await create(draft({ notes: 'Fitting included' })).expect(201);
    await act(body.id, 'accept').expect(409);
    await act(body.id, 'convert').expect(409);
    expect((await act(body.id, 'send').expect(200)).body.status).toBe('sent');
    expect((await act(body.id, 'accept').expect(200)).body.status).toBe('accepted');

    const converted = await act(body.id, 'convert').expect(201);
    const invoice = await t.http().get(`/api/invoices/${converted.body.invoiceId}`).set(owner).expect(200);
    expect(invoice.body).toMatchObject({
      number: 'INV-0001',
      state: 'draft',
      issueDate: day(0),
      dueDate: day(15),
      customer: { id: maharashtra },
      notes: 'From quotation QUO-0001.\nFitting included',
      totals: { total: 158_700 },
    });
    expect(invoice.body.items.map((i: { description: string }) => i.description)).toEqual(['Shop sign', 'Brackets']);

    const after = await t.http().get(`/api/quotations/${body.id}`).set(owner).expect(200);
    expect(after.body).toMatchObject({
      status: 'converted',
      invoiceId: converted.body.invoiceId,
      invoiceNumber: 'INV-0001',
    });
    const again = await act(body.id, 'convert').expect(409);
    expect(again.body.message).toBe('This quotation was already converted into an invoice');
  });

  it('converts a sent quotation directly, but not an expired or declined one', async () => {
    const sent = (await create(draft()).expect(201)).body;
    await act(sent.id, 'send').expect(200);
    await act(sent.id, 'convert').expect(201);

    const old = (await create(draft({ issueDate: day(-40), validUntil: day(-10) })).expect(201)).body;
    await act(old.id, 'send').expect(200);
    const view = await t.http().get(`/api/quotations/${old.id}`).set(owner).expect(200);
    expect(view.body.status).toBe('expired');
    const refused = await act(old.id, 'convert').expect(409);
    expect(refused.body.message).toBe(`This quotation expired on ${day(-10)}`);
    await act(old.id, 'accept').expect(409);
    expect((await act(old.id, 'decline').expect(200)).body.status).toBe('declined');
    await act(old.id, 'convert').expect(409);
  });

  it('lists quotations with status filters and search', async () => {
    await create(draft()).expect(201);
    const old = (await create(draft({ issueDate: day(-40), validUntil: day(-10) })).expect(201)).body;
    await act(old.id, 'send').expect(200);
    await create(draft({ customerId: delhi })).expect(201);

    const all = await t.http().get('/api/quotations').set(owner).expect(200);
    expect(all.body.total).toBe(3);
    const expired = await t.http().get('/api/quotations?status=expired').set(owner).expect(200);
    expect(expired.body.data.map((q: { number: string }) => q.number)).toEqual(['QUO-0002']);
    const search = await t.http().get('/api/quotations?search=kapoor').set(owner).expect(200);
    expect(search.body.data.map((q: { number: string }) => q.number)).toEqual(['QUO-0003']);
    await t.http().get('/api/quotations?status=paid').set(owner).expect(400);
  });

  it('deletes drafts', async () => {
    const { body } = await create(draft()).expect(201);
    await t.http().delete(`/api/quotations/${body.id}`).set(owner).expect(204);
    await t.http().get(`/api/quotations/${body.id}`).set(owner).expect(404);
  });

  it('downloads a quotation PDF', async () => {
    const { body } = await create(draft({ notes: 'Valid for the listed sizes' })).expect(201);
    const res = await t
      .http()
      .get(`/api/quotations/${body.id}/pdf`)
      .set(owner)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe('attachment; filename="quotation-QUO-0001.pdf"');
    const text = (res.body as Buffer).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('(Quotation QUO-0001)');
    expect(text).toContain('(Shop sign)');
    expect(text).toContain('(1,587.00)');
    expect(text).toContain('(Valid for the listed sizes)');
  });
});

describe('quotation access', () => {
  it('refuses bad fields, customers of other businesses, viewers and other businesses', async () => {
    const invalid = await create({ customerId: maharashtra, issueDate: day(0), validUntil: day(-1), items: [] }).expect(
      400,
    );
    expect(Object.keys(invalid.body.errors).sort()).toEqual(['items', 'validUntil']);
    const foreign = (await t.http().post('/api/customers').set(other).send({ name: 'Elsewhere', stateCode: '27' }))
      .body;
    const res = await create(draft({ customerId: foreign.id })).expect(400);
    expect(res.body.errors).toEqual({ customerId: 'Choose one of your customers' });

    const email = 'viewer@example.com';
    await t
      .http()
      .post('/api/users')
      .set(owner)
      .send({ name: 'viewer', email, password: 'ledger-2026', role: 'viewer' })
      .expect(201);
    const login = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
    const viewer = bearer(login.body.tokens.accessToken);
    await create(draft(), viewer).expect(403);
    const { body } = await create(draft()).expect(201);
    await t.http().get(`/api/quotations/${body.id}`).set(viewer).expect(200);
    await act(body.id, 'send', viewer).expect(403);

    await t.http().get(`/api/quotations/${body.id}`).set(other).expect(404);
    await act(body.id, 'send', other).expect(404);
    expect((await t.http().get('/api/quotations').set(other).expect(200)).body.total).toBe(0);
    await t.http().get('/api/quotations').expect(401);
  });
});
