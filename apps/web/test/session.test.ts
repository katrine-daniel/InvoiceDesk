import { describe, expect, it } from 'vitest';
import {
  ACCESS_COOKIE,
  formFields,
  login,
  logout,
  REFRESH_COOKIE,
  register,
  safeNextPath,
  sessionCookies,
} from '../lib/session';

const tokens = {
  accessToken: 'access',
  expiresIn: 900,
  refreshToken: 'refresh',
  refreshExpiresIn: 2_592_000,
  tokenType: 'Bearer' as const,
};

function respond(status: number, body?: unknown, calls: { url: string; init?: RequestInit }[] = []) {
  return (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

describe('session cookies', () => {
  it('keeps both tokens in httpOnly cookies, the access one ending a little early', () => {
    const [access, refresh] = sessionCookies(tokens, true);
    expect(access).toEqual({
      name: ACCESS_COOKIE,
      value: 'access',
      options: { httpOnly: true, sameSite: 'lax', secure: true, path: '/', maxAge: 870 },
    });
    expect(refresh).toMatchObject({ name: REFRESH_COOKIE, value: 'refresh', options: { maxAge: 2_592_000 } });
  });
});

describe('auth requests', () => {
  it('posts the credentials as JSON and returns the session', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const session = { user: { email: 'a@b.example' }, business: {}, tokens };
    const result = await login(
      'http://api.test/api/',
      { email: 'a@b.example', password: 'x' },
      respond(200, session, calls),
    );
    expect(result).toEqual({ ok: true, data: session });
    expect(calls[0]!.url).toBe('http://api.test/api/auth/login');
    expect(calls[0]!.init?.method).toBe('POST');
    expect(JSON.parse(calls[0]!.init!.body as string)).toEqual({ email: 'a@b.example', password: 'x' });
  });

  it('passes on the API message and field errors', async () => {
    expect(
      await login(
        'http://api.test/api',
        { email: 'a@b.example', password: 'x' },
        respond(401, {
          message: 'Email or password is incorrect',
        }),
      ),
    ).toEqual({ ok: false, status: 401, message: 'Email or password is incorrect', errors: undefined });

    const invalid = await register(
      'http://api.test/api',
      {},
      respond(400, {
        message: 'Some fields are not valid',
        errors: { email: 'Enter a valid email address' },
      }),
    );
    expect(invalid).toMatchObject({ ok: false, status: 400, errors: { email: 'Enter a valid email address' } });
  });

  it('explains when the API is down or answers with something odd', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect(await login('http://api.test/api', { email: 'a@b.example', password: 'x' }, down)).toMatchObject({
      ok: false,
      status: 0,
      message: expect.stringContaining('could not be reached'),
    });
    expect(await register('http://api.test/api', {}, respond(502))).toMatchObject({
      ok: false,
      message: 'Something went wrong (HTTP 502)',
    });
  });

  it('treats a 204 logout as success', async () => {
    expect(await logout('http://api.test/api', 'refresh', respond(204))).toEqual({ ok: true, data: undefined });
  });
});

describe('form helpers', () => {
  it('only redirects to paths on this site', () => {
    expect(safeNextPath('/?status=overdue')).toBe('/?status=overdue');
    for (const bad of [undefined, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:x']) {
      expect(safeNextPath(bad)).toBe('/');
    }
  });

  it('drops empty optional fields', () => {
    const form = new FormData();
    form.set('email', 'a@b.example');
    form.set('gstin', '  ');
    expect(formFields(form, ['email', 'gstin', 'missing'])).toEqual({ email: 'a@b.example' });
  });
});
