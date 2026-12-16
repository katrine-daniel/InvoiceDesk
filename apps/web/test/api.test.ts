import { describe, expect, it } from 'vitest';
import { apiRequest, queryString, SignInRequiredError } from '../lib/api';
import { listQueryString, loadDashboard, parseListQuery } from '../lib/data';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('apiRequest', () => {
  it('sends the token and the JSON body', async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen = { url, init };
      return json({ id: 'inv_1' }, 201);
    }) as typeof fetch;
    const result = await apiRequest('http://api.test/api/', '/invoices', {
      method: 'POST',
      token: 'tok',
      body: { a: 1 },
      fetchImpl,
    });
    expect(result).toEqual({ ok: true, data: { id: 'inv_1' } });
    expect(seen?.url).toBe('http://api.test/api/invoices');
    expect(new Headers(seen?.init?.headers).get('authorization')).toBe('Bearer tok');
    expect(seen?.init?.body).toBe('{"a":1}');
  });

  it('returns API messages and field errors, and names forbidden actions', async () => {
    const conflict = (async () => json({ message: 'A sent invoice cannot be edited' }, 409)) as unknown as typeof fetch;
    expect(await apiRequest('http://api.test', '/x', { token: 't', fetchImpl: conflict })).toEqual({
      ok: false,
      status: 409,
      message: 'A sent invoice cannot be edited',
      errors: undefined,
    });
    const forbidden = (async () => new Response('', { status: 403 })) as unknown as typeof fetch;
    const res = await apiRequest('http://api.test', '/x', { token: 't', fetchImpl: forbidden });
    expect(res.ok || res.message).toBe('Your role does not allow this');
  });

  it('asks for sign-in on 401 or without a token, and survives a network failure', async () => {
    const unauthorized = (async () => json({}, 401)) as unknown as typeof fetch;
    await expect(apiRequest('http://api.test', '/x', { token: 't', fetchImpl: unauthorized })).rejects.toBeInstanceOf(
      SignInRequiredError,
    );
    await expect(apiRequest('http://api.test', '/x')).rejects.toBeInstanceOf(SignInRequiredError);
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const res = await apiRequest('http://api.test', '/x', { token: 't', fetchImpl: down });
    expect(res).toMatchObject({ ok: false, status: 0 });
  });

  it('treats 204 as success with no body', async () => {
    const fetchImpl = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    expect(await apiRequest('http://api.test', '/x', { method: 'DELETE', token: 't', fetchImpl })).toEqual({
      ok: true,
      data: undefined,
    });
  });
});

describe('list queries in the URL', () => {
  it('reads valid values and drops broken ones', () => {
    expect(parseListQuery({ status: 'overdue', page: '2', search: 'sharma' })).toMatchObject({
      status: 'overdue',
      page: 2,
      search: 'sharma',
    });
    const broken = parseListQuery({ status: 'late', page: '-1', search: 'gupta' });
    expect([broken.status, broken.page, broken.search]).toEqual([undefined, 1, 'gupta']);
  });

  it('writes only what differs from the defaults', () => {
    expect(listQueryString(parseListQuery({}))).toBe('');
    expect(listQueryString({ ...parseListQuery({ status: 'due', search: 'a b' }), page: 3 })).toBe(
      '?status=due&search=a+b&page=3',
    );
    expect(queryString({ a: undefined, b: '', c: 0 })).toBe('?c=0');
  });
});

describe('demo data with search and pages', () => {
  it('filters and pages the demo invoices like the API does', async () => {
    const result = await loadDashboard({ today: '2026-12-10', query: parseListQuery({ search: 'gupta' }) });
    expect(result.invoices.data.map((i) => i.customerName)).toEqual(['Gupta Hardware', 'Gupta Hardware']);
    const page = await loadDashboard({ today: '2026-12-10', query: parseListQuery({ pageSize: '3', page: '3' }) });
    expect(page.invoices).toMatchObject({ total: 7, totalPages: 3, page: 3 });
    expect(page.invoices.data).toHaveLength(1);
    // The summary always covers every invoice, not just the page.
    expect(page.summary.counts.overdue).toBe(1);
  });

  it('asks the API for the requested page and filters', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return url.includes('/summary')
        ? json({ outstanding: 0, overdue: 0, collected: 0, counts: {} })
        : json({ data: [], page: 2, pageSize: 20, total: 21, totalPages: 2 });
    }) as typeof fetch;
    const result = await loadDashboard({
      apiUrl: 'http://api.test/api',
      accessToken: 'tok',
      today: '2026-12-10',
      query: parseListQuery({ status: 'due', page: '2' }),
      fetchImpl,
    });
    expect(result.source).toBe('api');
    expect(urls).toContain('http://api.test/api/invoices?status=due&page=2&today=2026-12-10');
  });
});
