import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: { Authorization: string };
let other: { Authorization: string };

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
// The test clock stands at 15 December 2026 in India.
const rent = { date: '2026-12-01', category: 'rent', amount: 25_000_00, method: 'bank_transfer', payee: 'Landlord' };
const fuel = {
  date: '2026-12-10',
  category: 'travel',
  amount: 1_250_00,
  method: 'upi',
  description: 'Fuel for deliveries',
};
const create = (body: object, auth = owner) => t.http().post('/api/expenses').set(auth).send(body);

beforeEach(async () => {
  t = await createTestApp();
  owner = bearer((await registerBusiness(t)).accessToken);
  other = bearer((await registerBusiness(t, { businessName: 'Other (demo)', email: 'other@example.com' })).accessToken);
});

afterEach(async () => {
  await t.app.close();
});

describe('expenses', () => {
  it('records expenses and lists them newest first with totals per category', async () => {
    const created = await create(rent).expect(201);
    expect(created.body).toEqual({ id: expect.any(String), ...rent, description: null });
    await create(fuel).expect(201);
    await create({ ...fuel, date: '2026-11-20', amount: 800_00 }).expect(201);

    const all = await t.http().get('/api/expenses').set(owner).expect(200);
    expect(all.body.data.map((e: { date: string }) => e.date)).toEqual(['2026-12-10', '2026-12-01', '2026-11-20']);
    expect(all.body).toMatchObject({
      total: 3,
      amount: 27_050_00,
      byCategory: [
        { category: 'rent', amount: 25_000_00, count: 1 },
        { category: 'travel', amount: 2_050_00, count: 2 },
      ],
    });
    const december = await t.http().get('/api/expenses?from=2026-12-01&to=2026-12-31&category=travel').set(owner);
    expect(december.body).toMatchObject({ total: 1, amount: 1_250_00 });
    const search = await t.http().get('/api/expenses?search=deliveries&pageSize=1').set(owner).expect(200);
    expect(search.body).toMatchObject({ total: 2, totalPages: 2, amount: 2_050_00 });
    expect(search.body.data).toHaveLength(1);
    await t.http().get('/api/expenses?from=2026-12-31&to=2026-12-01').set(owner).expect(400);
  });

  it('refuses dates in the future, also on edit', async () => {
    const future = await create({ ...rent, date: '2026-12-16' }).expect(400);
    expect(future.body.errors).toEqual({ date: 'An expense cannot be dated in the future' });
    const { body } = await create(rent).expect(201);
    await t.http().patch(`/api/expenses/${body.id}`).set(owner).send({ date: '2027-01-01' }).expect(400);
  });

  it('changes and deletes an expense', async () => {
    const { body } = await create(rent).expect(201);
    const changed = await t
      .http()
      .patch(`/api/expenses/${body.id}`)
      .set(owner)
      .send({ amount: 26_000_00, payee: null, description: 'December rent' })
      .expect(200);
    expect(changed.body).toMatchObject({ amount: 26_000_00, payee: null, description: 'December rent' });
    await t.http().delete(`/api/expenses/${body.id}`).set(owner).expect(204);
    await t.http().get(`/api/expenses/${body.id}`).set(owner).expect(404);
  });

  it('counts expenses as money out on the dashboard, with monthly totals', async () => {
    await create(rent).expect(201);
    await create({ ...fuel, date: '2026-11-20' }).expect(201);
    const res = await t.http().get('/api/analytics?from=2026-11-01&to=2026-12-31').set(owner).expect(200);
    expect(res.body.expenses).toMatchObject({
      total: 26_250_00,
      byMonth: [
        { month: '2026-11', amount: 1_250_00 },
        { month: '2026-12', amount: 25_000_00 },
      ],
    });
    expect(res.body.cashFlow.map((m: { moneyOut: number }) => m.moneyOut)).toEqual([1_250_00, 25_000_00]);
    expect(res.body.recentActivity[0]).toMatchObject({ type: 'expense_paid', name: 'Landlord' });
  });

  it('lets viewers read only and keeps businesses apart', async () => {
    const { body } = await create(rent).expect(201);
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
    await t.http().get('/api/expenses').set(viewer).expect(200);
    await create(fuel, viewer).expect(403);
    await t.http().patch(`/api/expenses/${body.id}`).set(viewer).send({ amount: 1 }).expect(403);
    await t.http().delete(`/api/expenses/${body.id}`).set(viewer).expect(403);

    await t.http().get(`/api/expenses/${body.id}`).set(other).expect(404);
    await t.http().patch(`/api/expenses/${body.id}`).set(other).send({ amount: 1 }).expect(404);
    await t.http().delete(`/api/expenses/${body.id}`).set(other).expect(404);
    expect((await t.http().get('/api/expenses').set(other).expect(200)).body).toMatchObject({ total: 0, amount: 0 });
    await t.http().get('/api/expenses').expect(401);
  });
});
