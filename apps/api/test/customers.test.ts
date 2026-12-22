import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const sharma = { name: 'Sharma Traders', stateCode: '27', gstin: '27AAAAA0000A1Z5', email: 'Accounts@Sharma.example' };

async function addUser(role: 'accountant' | 'viewer') {
  const email = `${role}@example.com`;
  await t.http().post('/api/users').set(owner).send({ name: role, email, password: 'ledger-2026', role }).expect(201);
  const res = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
  return bearer(res.body.tokens.accessToken);
}

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
});

afterEach(async () => {
  await t.app.close();
});

describe('customers', () => {
  it('creates, reads, updates and deletes a customer', async () => {
    const created = await t.http().post('/api/customers').set(owner).send(sharma).expect(201);
    expect(created.body).toMatchObject({ name: 'Sharma Traders', email: 'accounts@sharma.example', phone: null });
    const id = created.body.id;

    await t.http().get(`/api/customers/${id}`).set(owner).expect(200);
    const updated = await t
      .http()
      .patch(`/api/customers/${id}`)
      .set(owner)
      .send({ phone: '+91 90000 00001', email: null })
      .expect(200);
    expect(updated.body).toMatchObject({ phone: '+91 90000 00001', email: null, gstin: '27AAAAA0000A1Z5' });

    await t.http().delete(`/api/customers/${id}`).set(owner).expect(204);
    await t.http().get(`/api/customers/${id}`).set(owner).expect(404);
  });

  it('validates fields and keeps the GSTIN in step with the state', async () => {
    const bad = await t.http().post('/api/customers').set(owner).send({ name: '', stateCode: '99' }).expect(400);
    expect(Object.keys(bad.body.errors).sort()).toEqual(['name', 'stateCode']);
    const { body } = await t.http().post('/api/customers').set(owner).send(sharma).expect(201);
    const moved = await t.http().patch(`/api/customers/${body.id}`).set(owner).send({ stateCode: '06' }).expect(400);
    expect(moved.body.errors).toHaveProperty('gstin');
  });

  it('searches and pages by name', async () => {
    for (const name of ['Mehta Clinic', 'Gupta Hardware', 'Sharma Traders', 'Sharma Sweets']) {
      await t.http().post('/api/customers').set(owner).send({ name, stateCode: '27' }).expect(201);
    }
    const page = await t.http().get('/api/customers?pageSize=2&page=2').set(owner).expect(200);
    expect(page.body).toMatchObject({ total: 4, totalPages: 2, page: 2 });
    expect(page.body.data.map((c: { name: string }) => c.name)).toEqual(['Sharma Sweets', 'Sharma Traders']);
    const found = await t.http().get('/api/customers?search=SHARMA').set(owner).expect(200);
    expect(found.body.total).toBe(2);
    await t.http().get('/api/customers?pageSize=1000').set(owner).expect(400);
  });

  it('lets accountants edit and viewers only read', async () => {
    const accountant = await addUser('accountant');
    const viewer = await addUser('viewer');
    const { body } = await t.http().post('/api/customers').set(accountant).send(sharma).expect(201);
    await t.http().get('/api/customers').set(viewer).expect(200);
    await t.http().post('/api/customers').set(viewer).send(sharma).expect(403);
    await t.http().patch(`/api/customers/${body.id}`).set(viewer).send({ name: 'X' }).expect(403);
    await t.http().delete(`/api/customers/${body.id}`).set(viewer).expect(403);
  });

  it("never shows or changes another business's customers", async () => {
    const { body } = await t.http().post('/api/customers').set(owner).send(sharma).expect(201);
    await t.http().get(`/api/customers/${body.id}`).set(other).expect(404);
    await t.http().patch(`/api/customers/${body.id}`).set(other).send({ name: 'Mine now' }).expect(404);
    await t.http().delete(`/api/customers/${body.id}`).set(other).expect(404);
    expect((await t.http().get('/api/customers').set(other).expect(200)).body.total).toBe(0);
    expect((await t.http().get(`/api/customers/${body.id}`).set(owner).expect(200)).body.name).toBe('Sharma Traders');
  });

  it('keeps a customer that has invoices', async () => {
    const { body } = await t.http().post('/api/customers').set(owner).send(sharma).expect(201);
    await t
      .http()
      .post('/api/invoices')
      .set(owner)
      .send({
        customerId: body.id,
        issueDate: '2026-12-16',
        dueDate: '2026-12-31',
        items: [{ description: 'Kurta stitching', quantity: 1, unitPrice: 80_000, gstRate: 5 }],
      })
      .expect(201);
    await t.http().delete(`/api/customers/${body.id}`).set(owner).expect(409);
    const list = await t.http().get('/api/customers').set(owner).expect(200);
    expect(list.body.data[0].invoiceCount).toBe(1);
  });

  it('needs a token', async () => {
    await t.http().get('/api/customers').expect(401);
  });
});
