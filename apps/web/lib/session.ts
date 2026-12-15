import type { AuthSession, AuthTokens } from '@invoicedesk/shared';

/**
 * Talking to the API's /auth endpoints and keeping the tokens in cookies. No React here, so it can be tested
 * on its own. Tokens live in httpOnly cookies: page scripts never see them.
 */

export const ACCESS_COOKIE = 'invoicedesk_access';
export const REFRESH_COOKIE = 'invoicedesk_refresh';

export interface CookieToSet {
  name: string;
  value: string;
  options: { httpOnly: true; sameSite: 'lax'; secure: boolean; path: '/'; maxAge: number };
}

/** The two cookies for a token pair. The access cookie ends a little before the token does, so it is refreshed in time. */
export function sessionCookies(tokens: AuthTokens, secure = process.env.NODE_ENV === 'production'): CookieToSet[] {
  const base = { httpOnly: true, sameSite: 'lax', secure, path: '/' } as const;
  return [
    {
      name: ACCESS_COOKIE,
      value: tokens.accessToken,
      options: { ...base, maxAge: Math.max(tokens.expiresIn - 30, 1) },
    },
    { name: REFRESH_COOKIE, value: tokens.refreshToken, options: { ...base, maxAge: tokens.refreshExpiresIn } },
  ];
}

export type AuthResult<T> =
  { ok: true; data: T } | { ok: false; status: number; message: string; errors?: Record<string, string> };

/** POSTs to an /auth endpoint and turns any failure into a message fit to show on a form. */
export async function postAuth<T>(
  apiUrl: string,
  path: 'login' | 'register' | 'refresh' | 'logout',
  body: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<AuthResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    return { ok: false, status: 0, message: 'The InvoiceDesk API could not be reached. Try again in a moment.' };
  }
  if (res.status === 204) return { ok: true, data: undefined as T };
  const json = (await res.json().catch(() => ({}))) as {
    message?: unknown;
    errors?: Record<string, string>;
  };
  if (res.ok) return { ok: true, data: json as T };
  const message = typeof json.message === 'string' ? json.message : `Something went wrong (HTTP ${res.status})`;
  return { ok: false, status: res.status, message, errors: json.errors };
}

export const login = (apiUrl: string, body: { email: string; password: string }, fetchImpl?: typeof fetch) =>
  postAuth<AuthSession>(apiUrl, 'login', body, fetchImpl);

export const register = (apiUrl: string, body: Record<string, string>, fetchImpl?: typeof fetch) =>
  postAuth<AuthSession>(apiUrl, 'register', body, fetchImpl);

export const refresh = (apiUrl: string, refreshToken: string, fetchImpl?: typeof fetch) =>
  postAuth<AuthTokens>(apiUrl, 'refresh', { refreshToken }, fetchImpl);

export const logout = (apiUrl: string, refreshToken: string, fetchImpl?: typeof fetch) =>
  postAuth<void>(apiUrl, 'logout', { refreshToken }, fetchImpl);

/** Where to go after signing in: only paths on this site, never another origin (`//evil.example`). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  return next;
}

/** Turns a form submission into plain strings, leaving out empty optional fields. */
export function formFields(form: FormData, names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = form.get(name);
    if (typeof value === 'string' && value.trim() !== '') out[name] = value;
  }
  return out;
}
