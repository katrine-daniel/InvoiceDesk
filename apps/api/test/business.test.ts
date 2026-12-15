import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

let t: TestApp;
let owner: string;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function addUser(role: 'accountant' | 'viewer'): Promise<string> {
  const email = `${role}@example.com`;
  await t
    .http()
    .post('/api/users')
    .set(bearer(owner))
    .send({ name: role, email, password: 'ledger-2026', role })
    .expect(201);
  const res = await t.http().post('/api/auth/login').send({ email, password: 'ledger-2026' }).expect(200);
  return res.body.tokens.accessToken;
}

beforeEach(async () => {
  t = await createTestApp();
  owner = (await registerBusiness(t)).accessToken;
});

afterEach(async () => {
  await t.app.close();
});

describe('business profile', () => {
  it('is readable by everyone in the business', async () => {
    const viewer = await addUser('viewer');
    const res = await t.http().get('/api/business').set(bearer(viewer)).expect(200);
    expect(res.body).toMatchObject({ name: 'Asha Tailors (demo)', stateCode: '27', gstin: null });
  });

  it('can be changed by the owner', async () => {
    const res = await t
      .http()
      .patch('/api/business')
      .set(bearer(owner))
      .send({ name: 'Asha Tailoring (demo)', gstin: '27AAAAA0000A1Z5' })
      .expect(200);
    expect(res.body).toMatchObject({ name: 'Asha Tailoring (demo)', gstin: '27AAAAA0000A1Z5' });
    await t.http().patch('/api/business').set(bearer(owner)).send({ gstin: null }).expect(200);
  });

  it('cannot be changed by an accountant or a viewer', async () => {
    for (const token of [await addUser('accountant'), await addUser('viewer')]) {
      await t.http().patch('/api/business').set(bearer(token)).send({ name: 'Taken over' }).expect(403);
    }
  });

  it('keeps the GSTIN in step with the state code', async () => {
    await t.http().patch('/api/business').set(bearer(owner)).send({ gstin: '27AAAAA0000A1Z5' }).expect(200);
    const res = await t.http().patch('/api/business').set(bearer(owner)).send({ stateCode: '06' }).expect(400);
    expect(res.body.errors).toHaveProperty('gstin');
  });
});

describe('team members and roles', () => {
  it('are added by the owner into the owner’s business', async () => {
    await addUser('accountant');
    const res = await t.http().get('/api/users').set(bearer(owner)).expect(200);
    expect(res.body.map((u: { role: string }) => u.role)).toEqual(['owner', 'accountant']);
    const businessIds = new Set(res.body.map((u: { businessId: string }) => u.businessId));
    expect(businessIds.size).toBe(1);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('cannot be managed by an accountant or viewer', async () => {
    for (const token of [await addUser('accountant'), await addUser('viewer')]) {
      await t.http().get('/api/users').set(bearer(token)).expect(403);
      await t
        .http()
        .post('/api/users')
        .set(bearer(token))
        .send({ name: 'Me', email: 'me2@example.com', password: 'ledger-2026', role: 'owner' })
        .expect(403);
    }
  });

  it('need a unique email', async () => {
    await t
      .http()
      .post('/api/users')
      .set(bearer(owner))
      .send({ name: 'Copy', email: 'asha@example.com', password: 'ledger-2026', role: 'viewer' })
      .expect(409);
  });

  it('can read invoices whatever their role', async () => {
    for (const token of [await addUser('accountant'), await addUser('viewer')]) {
      await t.http().get('/api/invoices').set(bearer(token)).expect(200);
    }
  });
});
