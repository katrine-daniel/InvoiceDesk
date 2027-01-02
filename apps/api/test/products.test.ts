import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const kurta = { name: 'Cotton kurta', kind: 'goods', code: '6109', unit: 'pcs', unitPrice: 85_000, gstRate: 5 };
const alteration = { name: 'Alteration', kind: 'service', code: '998821', unitPrice: 30_000, gstRate: 18 };
const create = (body: object, auth = owner) => t.http().post('/api/products').set(auth).send(body);

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
});

afterEach(async () => {
  await t.app.close();
});

describe('product catalogue', () => {
  it('adds goods and services and lists them by name, with search and kind', async () => {
    const created = await create(kurta).expect(201);
    expect(created.body).toEqual({ id: expect.any(String), ...kurta });
    const service = await create({ ...alteration, unit: '' }).expect(201);
    expect(service.body).toMatchObject({ unit: null, code: '998821' });

    const all = await t.http().get('/api/products').set(owner).expect(200);
    expect(all.body).toMatchObject({ total: 2, page: 1 });
    expect(all.body.data.map((p: { name: string }) => p.name)).toEqual(['Alteration', 'Cotton kurta']);
    const services = await t.http().get('/api/products?kind=service').set(owner).expect(200);
    expect(services.body.data.map((p: { name: string }) => p.name)).toEqual(['Alteration']);
    const byCode = await t.http().get('/api/products?search=6109').set(owner).expect(200);
    expect(byCode.body.total).toBe(1);
    await t.http().get(`/api/products/${created.body.id}`).set(owner).expect(200);
  });

  it('keeps names unique, ignoring case', async () => {
    await create(kurta).expect(201);
    const res = await create({ ...kurta, name: 'COTTON KURTA' }).expect(409);
    expect(res.body.message).toMatch(/already exists/);
    const second = await create(alteration).expect(201);
    await t.http().patch(`/api/products/${second.body.id}`).set(owner).send({ name: 'cotton kurta' }).expect(409);
    // Another business may use the same name.
    await create(kurta, other).expect(201);
  });

  it('checks the code against the kind, also after a change', async () => {
    const bad = await create({ ...kurta, code: '998821' }).expect(400);
    expect(bad.body.errors).toEqual({ code: 'Codes starting with 99 are SACs; choose Service' });
    const { body } = await create(kurta).expect(201);
    const kind = await t.http().patch(`/api/products/${body.id}`).set(owner).send({ kind: 'service' }).expect(400);
    expect(kind.body.errors).toEqual({ code: 'A SAC has 6 digits and starts with 99' });
    const changed = await t
      .http()
      .patch(`/api/products/${body.id}`)
      .set(owner)
      .send({ kind: 'service', code: null, unitPrice: 90_000, gstRate: 12 })
      .expect(200);
    expect(changed.body).toMatchObject({ kind: 'service', code: null, unitPrice: 90_000, gstRate: 12 });
  });

  it('deletes a product', async () => {
    const { body } = await create(kurta).expect(201);
    await t.http().delete(`/api/products/${body.id}`).set(owner).expect(204);
    await t.http().get(`/api/products/${body.id}`).set(owner).expect(404);
    await t.http().delete(`/api/products/${body.id}`).set(owner).expect(404);
  });

  it('lets viewers read only and keeps businesses apart', async () => {
    const { body } = await create(kurta).expect(201);
    await t
      .http()
      .post('/api/users')
      .set(owner)
      .send({ name: 'viewer', email: 'viewer@example.com', password: 'ledger-2026', role: 'viewer' })
      .expect(201);
    const login = await t
      .http()
      .post('/api/auth/login')
      .send({ email: 'viewer@example.com', password: 'ledger-2026' })
      .expect(200);
    const viewer = bearer(login.body.tokens.accessToken);
    await t.http().get('/api/products').set(viewer).expect(200);
    await create(alteration, viewer).expect(403);
    await t.http().patch(`/api/products/${body.id}`).set(viewer).send({ unitPrice: 1 }).expect(403);
    await t.http().delete(`/api/products/${body.id}`).set(viewer).expect(403);

    await t.http().get(`/api/products/${body.id}`).set(other).expect(404);
    await t.http().patch(`/api/products/${body.id}`).set(other).send({ unitPrice: 1 }).expect(404);
    await t.http().delete(`/api/products/${body.id}`).set(other).expect(404);
    expect((await t.http().get('/api/products').set(other).expect(200)).body.total).toBe(0);
    await t.http().get('/api/products').expect(401);
  });
});
