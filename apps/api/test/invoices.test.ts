import type { Invoice } from '@invoicedesk/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

const base = {
  customerName: 'Sharma Traders',
  issueDate: '2026-11-20',
  supplyType: 'intra_state',
  state: 'sent',
  // ₹1,000 + 18% GST = ₹1,180
  items: [{ description: 'Shop board', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  payments: [],
} satisfies Omit<Invoice, 'id' | 'number' | 'dueDate'>;

const invoices: Invoice[] = [
  { ...base, id: 'a', number: 'PNS-001', dueDate: '2026-12-01' },
  { ...base, id: 'b', number: 'PNS-002', dueDate: '2026-12-20', payments: [{ date: '2026-12-05', amount: 18_000 }] },
  { ...base, id: 'c', number: 'PNS-003', dueDate: '2026-12-20', payments: [{ date: '2026-12-05', amount: 118_000 }] },
  { ...base, id: 'd', number: 'PNS-004', dueDate: '2026-12-31', state: 'draft' },
];

describe('Invoices API', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  let otherAuth: { Authorization: string };
  const get = (url: string, headers = auth) => t.http().get(url).set(headers);

  beforeAll(async () => {
    t = await createTestApp();
    const mine = await registerBusiness(t);
    const other = await registerBusiness(t, { businessName: 'Other Shop (demo)', email: 'other@example.com' });
    t.invoices.set(mine.businessId, invoices);
    t.invoices.set(other.businessId, [{ ...base, id: 'z', number: 'OTH-001', dueDate: '2026-12-01' }]);
    auth = { Authorization: `Bearer ${mine.accessToken}` };
    otherAuth = { Authorization: `Bearer ${other.accessToken}` };
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('reports health', async () => {
    await t.http().get('/api/health').expect(200, { status: 'ok' });
  });

  it('lists invoices with status, totals and balance', async () => {
    const res = await get('/api/invoices?today=2026-12-10&sort=number&order=asc').expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 20, total: 4, totalPages: 1 });
    expect(
      res.body.data.map((i: { number: string; status: string; balanceDue: number }) => [
        i.number,
        i.status,
        i.balanceDue,
      ]),
    ).toEqual([
      ['PNS-001', 'overdue', 118_000],
      ['PNS-002', 'partially_paid', 100_000],
      ['PNS-003', 'paid', 0],
      ['PNS-004', 'draft', 0],
    ]);
    expect(res.body.data[0]).toMatchObject({
      daysOverdue: 9,
      totals: { taxable: 100_000, cgst: 9_000, sgst: 9_000, total: 118_000 },
    });
  });

  it('filters by status', async () => {
    const res = await get('/api/invoices?status=overdue&today=2026-12-10').expect(200);
    expect(res.body.data.map((i: { number: string }) => i.number)).toEqual(['PNS-001']);
  });

  it('returns dashboard totals', async () => {
    const res = await get('/api/invoices/summary?today=2026-12-10').expect(200);
    expect(res.body).toEqual({
      outstanding: 218_000,
      overdue: 118_000,
      collected: 136_000,
      counts: { draft: 1, cancelled: 0, paid: 1, partially_paid: 1, due: 0, overdue: 1 },
    });
  });

  it('rejects an unknown status or a bad date', async () => {
    await get('/api/invoices?status=late').expect(400);
    await get('/api/invoices?today=2026-02-30').expect(400);
  });

  it('only shows the signed-in business its own invoices', async () => {
    const res = await get('/api/invoices?today=2026-12-10', otherAuth).expect(200);
    expect(res.body.data.map((i: { number: string }) => i.number)).toEqual(['OTH-001']);
    const summary = await get('/api/invoices/summary?today=2026-12-10', otherAuth).expect(200);
    expect(summary.body.counts.overdue).toBe(1);
    expect(summary.body.outstanding).toBe(118_000);
  });

  it('ignores any business id the caller tries to pass', async () => {
    const mine = [...t.invoices.keys()][0]!;
    const res = await get(`/api/invoices?today=2026-12-10&businessId=${mine}`, otherAuth).expect(200);
    expect(res.body.data.map((i: { number: string }) => i.number)).toEqual(['OTH-001']);
  });
});
