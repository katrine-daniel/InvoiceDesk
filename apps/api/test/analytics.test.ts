import type { BillDetail, Invoice } from '@invoicedesk/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, registerBusiness, type TestApp } from './support';

// Today in the test app is 2026-12-15.
const invoice = (over: Partial<Invoice>): Invoice => ({
  id: over.number ?? 'x',
  number: 'INV-0001',
  customerName: 'Sharma Traders (demo)',
  issueDate: '2026-12-05',
  dueDate: '2026-12-30',
  supplyType: 'intra_state',
  state: 'sent',
  // ₹1,000 + 18% GST = ₹1,180
  items: [{ description: 'Shop board', quantity: 1, unitPrice: 100_000, gstRate: 18, discount: 0 }],
  payments: [],
  ...over,
});

const bill = (id: string, over: Partial<BillDetail> = {}): BillDetail => ({
  id,
  status: 'saved',
  vendorName: 'Paper Mart (demo)',
  vendorGstin: null,
  billNumber: id,
  billDate: '2026-12-10',
  taxable: 10_000,
  cgst: 900,
  sgst: 900,
  igst: 0,
  total: 11_800,
  notes: null,
  fileName: `${id}.pdf`,
  fileSize: 1,
  pageCount: 1,
  uploadedAt: '2026-12-10T00:00:00Z',
  extraction: { fields: {}, missing: [], warnings: [] } as unknown as BillDetail['extraction'],
  ...over,
});

describe('Analytics API', () => {
  let t: TestApp;
  let auth: { Authorization: string };
  let otherAuth: { Authorization: string };
  const get = (url: string, headers = auth) => t.http().get(url).set(headers);

  beforeAll(async () => {
    t = await createTestApp();
    const mine = await registerBusiness(t);
    const other = await registerBusiness(t, { businessName: 'Other Shop (demo)', email: 'other@example.com' });
    t.invoices.set(mine.businessId, [
      invoice({ number: 'INV-0001', payments: [{ date: '2026-12-12', amount: 50_000 }] }),
      invoice({
        number: 'INV-0002',
        customerName: 'Mehta Stores (demo)',
        issueDate: '2026-10-01',
        dueDate: '2026-10-31',
      }),
      invoice({ number: 'INV-0003', issueDate: '2026-11-01', dueDate: '2026-11-15' }),
      invoice({
        number: 'INV-0004',
        issueDate: '2026-11-02',
        dueDate: '2026-11-20',
        payments: [{ date: '2026-11-25', amount: 118_000 }],
      }),
      invoice({ number: 'INV-0005', state: 'draft' }),
    ]);
    t.invoices.set(other.businessId, [invoice({ number: 'OTH-0001' })]);
    for (const [businessId, b] of [
      [mine.businessId, bill('PM-1')],
      [mine.businessId, bill('PM-2', { billDate: '2026-11-03', total: 5_000 })],
      [mine.businessId, bill('PM-3', { status: 'needs_review' })],
      [other.businessId, bill('OT-1')],
    ] as const) {
      t.bills.bills.set(b.id, { businessId, bill: b, sha256: b.id, content: new Uint8Array() });
    }
    auth = { Authorization: `Bearer ${mine.accessToken}` };
    otherAuth = { Authorization: `Bearer ${other.accessToken}` };
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('defaults to the last 12 months and reports revenue, outstanding and overdue', async () => {
    const res = await get('/api/analytics').expect(200);
    expect(res.body).toMatchObject({
      from: '2026-01-01',
      to: '2026-12-15',
      today: '2026-12-15',
      revenue: { invoiced: 472_000, invoices: 4, collected: 168_000 },
      outstanding: { amount: 304_000, invoices: 3 },
      overdue: { amount: 236_000, invoices: 2 },
    });
    expect(res.body.cashFlow).toHaveLength(12);
    expect(res.body.cashFlow.slice(-2)).toEqual([
      { month: '2026-11', moneyIn: 118_000, moneyOut: 5_000, net: 113_000 },
      { month: '2026-12', moneyIn: 50_000, moneyOut: 11_800, net: 38_200 },
    ]);
  });

  it('ranks overdue customers and lists recent activity newest first', async () => {
    const res = await get('/api/analytics').expect(200);
    expect(res.body.topOverdueCustomers).toEqual([
      { customerId: null, customerName: 'Mehta Stores (demo)', amount: 118_000, invoices: 1, oldestDaysOverdue: 45 },
      { customerId: null, customerName: 'Sharma Traders (demo)', amount: 118_000, invoices: 1, oldestDaysOverdue: 30 },
    ]);
    expect(res.body.recentActivity.slice(0, 3)).toEqual([
      {
        type: 'payment_received',
        date: '2026-12-12',
        id: 'INV-0001',
        reference: 'INV-0001',
        name: 'Sharma Traders (demo)',
        amount: 50_000,
      },
      {
        type: 'bill_saved',
        date: '2026-12-10',
        id: 'PM-1',
        reference: 'PM-1',
        name: 'Paper Mart (demo)',
        amount: 11_800,
      },
      {
        type: 'invoice_sent',
        date: '2026-12-05',
        id: 'INV-0001',
        reference: 'INV-0001',
        name: 'Sharma Traders (demo)',
        amount: 118_000,
      },
    ]);
  });

  it('limits revenue and cash flow to a date range but keeps what is owed today', async () => {
    const res = await get('/api/analytics?from=2026-12-01&to=2026-12-31').expect(200);
    expect(res.body.revenue).toEqual({ invoiced: 118_000, invoices: 1, collected: 50_000 });
    expect(res.body.cashFlow).toEqual([{ month: '2026-12', moneyIn: 50_000, moneyOut: 11_800, net: 38_200 }]);
    expect(res.body.outstanding).toEqual({ amount: 304_000, invoices: 3 });
  });

  it('keeps businesses apart', async () => {
    const res = await get('/api/analytics', otherAuth).expect(200);
    expect(res.body.revenue).toEqual({ invoiced: 118_000, invoices: 1, collected: 0 });
    expect(res.body.cashFlow.at(-1)).toMatchObject({ moneyOut: 11_800 });
  });

  it('rejects bad ranges and requests without sign-in', async () => {
    await get('/api/analytics?from=2026-12-01').expect(400);
    await get('/api/analytics?from=2026-12-31&to=2026-12-01').expect(400);
    await get('/api/analytics?from=2025-01-01&to=2026-12-31').expect(400);
    await get('/api/analytics?from=2026-02-30&to=2026-03-01').expect(400);
    await get('/api/analytics?month=2026-12').expect(400);
    await t.http().get('/api/analytics').expect(401);
  });
});
