import { JwtService } from '@nestjs/jwt';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, signUp, testConfig, type TestApp } from './support';

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

afterEach(async () => {
  await t.app.close();
});

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('registration', () => {
  it('creates a business with its owner and signs them in', async () => {
    const res = await t
      .http()
      .post('/api/auth/register')
      .send({ ...signUp, email: ' Asha@Example.com ', gstin: '27aaaaa0000a1z5' })
      .expect(201);

    expect(res.body.user).toEqual({
      id: expect.any(String),
      businessId: res.body.business.id,
      email: 'asha@example.com',
      name: 'Asha',
      role: 'owner',
    });
    expect(res.body.business).toMatchObject({ name: 'Asha Tailors (demo)', stateCode: '27', gstin: '27AAAAA0000A1Z5' });
    expect(res.body.tokens).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const stored = [...t.store.users.values()][0]!;
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$04\$/);
    expect(stored.passwordHash).not.toContain(signUp.password);
  });

  it('lists every invalid field', async () => {
    const res = await t
      .http()
      .post('/api/auth/register')
      .send({ ...signUp, email: 'nope', password: 'short' })
      .expect(400);
    expect(Object.keys(res.body.errors).sort()).toEqual(['email', 'password']);
  });

  it('does not let a sign-up choose its role', async () => {
    await t
      .http()
      .post('/api/auth/register')
      .send({ ...signUp, role: 'viewer' })
      .expect(400);
  });

  it('refuses an email that already has an account, whatever its case', async () => {
    await registerBusiness(t);
    await t
      .http()
      .post('/api/auth/register')
      .send({ ...signUp, email: 'ASHA@example.com' })
      .expect(409);
    expect(t.store.businesses.size).toBe(1);
  });
});

describe('login', () => {
  beforeEach(async () => {
    await registerBusiness(t);
  });

  it('signs in with the right password', async () => {
    const res = await t
      .http()
      .post('/api/auth/login')
      .send({ email: 'ASHA@example.com', password: signUp.password })
      .expect(200);
    expect(res.body.user.email).toBe('asha@example.com');
    expect(res.body.business.name).toBe('Asha Tailors (demo)');
    expect(res.body.tokens.accessToken).toEqual(expect.any(String));
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await t
      .http()
      .post('/api/auth/login')
      .send({ email: signUp.email, password: 'wrong-123' })
      .expect(401);
    const unknown = await t
      .http()
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-123' })
      .expect(401);
    expect(wrong.body.message).toBe('Email or password is incorrect');
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('refuses a user who has no password yet', async () => {
    const user = [...t.store.users.values()][0]!;
    user.passwordHash = null;
    await t.http().post('/api/auth/login').send({ email: signUp.email, password: signUp.password }).expect(401);
  });
});

describe('protected routes', () => {
  it('need an access token', async () => {
    await t.http().get('/api/auth/me').expect(401);
    await t.http().get('/api/invoices').expect(401);
    await t.http().get('/api/invoices/summary').expect(401);
    await t.http().get('/api/business').expect(401);
    await t.http().get('/api/invoices').set(bearer('not-a-jwt')).expect(401);
    await t.http().get('/api/invoices').set({ Authorization: 'Basic abc' }).expect(401);
  });

  it('stay open where they should be', async () => {
    await t.http().get('/api/health').expect(200);
  });

  it('return the signed-in user and business', async () => {
    const { accessToken, businessId } = await registerBusiness(t);
    const res = await t.http().get('/api/auth/me').set(bearer(accessToken)).expect(200);
    expect(res.body.user).toMatchObject({ email: 'asha@example.com', role: 'owner', businessId });
    expect(res.body.business.id).toBe(businessId);
  });

  it('reject tokens signed with another secret, expired tokens and unsigned tokens', async () => {
    const { accessToken } = await registerBusiness(t);
    const { sub, bid, role } = JSON.parse(Buffer.from(accessToken.split('.')[1]!, 'base64url').toString());
    const claims = { bid, role };
    const options = { subject: sub, issuer: 'invoicedesk', audience: 'invoicedesk-api' };

    const forged = new JwtService({ secret: 'some-other-secret-that-is-also-long-enough' }).sign(claims, options);
    const expired = new JwtService({ secret: testConfig.jwtSecret }).sign(
      { ...claims, exp: Math.floor(Date.now() / 1000) - 60 },
      options,
    );
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const unsigned = `${header}.${accessToken.split('.')[1]}.`;

    for (const token of [forged, expired, unsigned]) {
      await t.http().get('/api/auth/me').set(bearer(token)).expect(401);
    }
  });

  it('stop working once the user is removed', async () => {
    const { accessToken } = await registerBusiness(t);
    t.store.users.clear();
    await t.http().get('/api/auth/me').set(bearer(accessToken)).expect(401);
  });
});

describe('refresh tokens', () => {
  it('swap a refresh token for a new pair', async () => {
    const { refreshToken } = await registerBusiness(t);
    const res = await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(200);
    expect(res.body.refreshToken).not.toBe(refreshToken);
    await t.http().get('/api/auth/me').set(bearer(res.body.accessToken)).expect(200);
  });

  it('work once; reusing one revokes the whole sign-in', async () => {
    const { refreshToken } = await registerBusiness(t);
    const first = await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(200);

    // Someone replays the old token: refused, and the newer token from the same sign-in stops working too.
    await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(401);
    await t.http().post('/api/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(401);
  });

  it('leave other sign-ins alone when one is revoked', async () => {
    const { refreshToken } = await registerBusiness(t);
    const other = await t.http().post('/api/auth/login').send({ email: signUp.email, password: signUp.password });
    await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(200);
    await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(401);
    await t.http().post('/api/auth/refresh').send({ refreshToken: other.body.tokens.refreshToken }).expect(200);
  });

  it('expire', async () => {
    const { refreshToken } = await registerBusiness(t);
    t.clock.now = new Date(t.clock.now.getTime() + 31 * 24 * 60 * 60 * 1000);
    await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(401);
  });

  it('are refused when unknown or malformed', async () => {
    await t
      .http()
      .post('/api/auth/refresh')
      .send({ refreshToken: 'x'.repeat(43) })
      .expect(401);
    await t.http().post('/api/auth/refresh').send({}).expect(400);
  });

  it('stop working after logout', async () => {
    const { refreshToken } = await registerBusiness(t);
    await t.http().post('/api/auth/logout').send({ refreshToken }).expect(204);
    await t.http().post('/api/auth/logout').send({ refreshToken }).expect(204);
    await t.http().post('/api/auth/refresh').send({ refreshToken }).expect(401);
  });
});
