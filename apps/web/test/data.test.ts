import { describe, expect, it } from 'vitest';
import { loadDashboard } from '../lib/data';
import { addDays, demoInvoices } from '../lib/demo';
import { formatDate } from '../lib/format';

const today = '2026-12-10';

describe('demo data', () => {
  it('shows every kind of invoice', async () => {
    const { source, summary, invoices } = await loadDashboard({ today });
    expect(source).toBe('demo');
    expect(invoices).toHaveLength(7);
    expect(summary.counts).toEqual({ draft: 1, cancelled: 0, paid: 1, partially_paid: 2, due: 2, overdue: 1 });
  });

  it('charges IGST to the customer in another state', () => {
    const delhi = demoInvoices(today).find((i) => i.number === 'PNS-003');
    expect(delhi?.supplyType).toBe('inter_state');
  });
});

describe('API data', () => {
  it('uses the API when it answers', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      const body = url.includes('/summary')
        ? {
            outstanding: 1,
            overdue: 0,
            collected: 0,
            counts: { draft: 0, cancelled: 0, paid: 0, partially_paid: 0, due: 1, overdue: 0 },
          }
        : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const result = await loadDashboard({ apiUrl: 'http://api.test/api/', today, fetchImpl });
    expect(result.source).toBe('api');
    expect(result.summary.outstanding).toBe(1);
    expect(urls.sort()).toEqual([
      'http://api.test/api/invoices/summary?today=2026-12-10',
      'http://api.test/api/invoices?today=2026-12-10',
    ]);
  });

  it('falls back to demo data and says why when the API fails', async () => {
    const fetchImpl = (async () => new Response('down', { status: 503 })) as unknown as typeof fetch;
    const result = await loadDashboard({ apiUrl: 'http://api.test/api', today, fetchImpl });
    expect(result.source).toBe('demo');
    expect(result.notice).toMatch(/HTTP 503/);
  });
});

describe('formatting', () => {
  it('writes dates the Indian way and adds days across months', () => {
    expect(formatDate('2026-12-10')).toBe('10 Dec 2026');
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
  });
});
