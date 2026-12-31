import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proxyApiFile } from '../lib/download';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../lib/session';

const file = {
  path: '/customers/c1/statement/pdf?from=2026-04-01&to=2026-12-31',
  here: '/customers/c1/statement?from=2026-04-01&to=2026-12-31',
  contentType: 'application/pdf',
  fallbackName: 'statement.pdf',
  failure: 'The statement could not be made.',
};

const request = (cookies: Record<string, string> = {}) =>
  new NextRequest('http://localhost:3000/customers/c1/statement/pdf', {
    headers: {
      cookie: Object.entries(cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; '),
    },
  });

describe('proxyApiFile', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('INVOICEDESK_API_URL', 'http://api.test/api/');
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('sends the file on with the token and download headers', async () => {
    fetchMock.mockResolvedValue(
      new Response('%PDF-1.4', { headers: { 'content-disposition': 'attachment; filename="s.pdf"' } }),
    );
    const res = await proxyApiFile(request({ [ACCESS_COOKIE]: 'tok' }), file);
    expect(fetchMock).toHaveBeenCalledWith(`http://api.test/api${file.path}`, {
      headers: { Authorization: 'Bearer tok' },
      cache: 'no-store',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="s.pdf"');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.text()).toBe('%PDF-1.4');
  });

  it('uses the fallback name when the API sends none', async () => {
    fetchMock.mockResolvedValue(new Response('x'));
    const res = await proxyApiFile(request({ [ACCESS_COOKIE]: 'tok' }), file);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="statement.pdf"');
  });

  it('goes to sign in, or to renew the token, and back to the page', async () => {
    const signIn = await proxyApiFile(request(), file);
    expect(signIn.status).toBe(307);
    expect(signIn.headers.get('location')).toBe(`http://localhost:3000/login?next=${encodeURIComponent(file.here)}`);
    const renew = await proxyApiFile(request({ [REFRESH_COOKIE]: 'r' }), file);
    expect(renew.headers.get('location')).toContain('/auth/refresh?next=');
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(new Response('', { status: 401 }));
    const expired = await proxyApiFile(request({ [ACCESS_COOKIE]: 'old', [REFRESH_COOKIE]: 'r' }), file);
    expect(expired.headers.get('location')).toContain('/auth/refresh?next=');
  });

  it('passes on API errors and an unreachable API', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 404 }));
    const missing = await proxyApiFile(request({ [ACCESS_COOKIE]: 'tok' }), file);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe(file.failure);

    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    expect((await proxyApiFile(request({ [ACCESS_COOKIE]: 'tok' }), file)).status).toBe(502);
  });

  it('needs the API to be configured', async () => {
    vi.stubEnv('INVOICEDESK_API_URL', '');
    expect((await proxyApiFile(request({ [ACCESS_COOKIE]: 'tok' }), file)).status).toBe(404);
  });
});
