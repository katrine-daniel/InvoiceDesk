import { describe, expect, it } from 'vitest';
import { analyticsQuerySchema, analyticsRange, buildAnalytics, monthsBetween, type Invoice } from '../src';

const invoice = (over: Partial<Invoice>): Invoice => ({
  id: over.number ?? 'x',
  number: 'INV-0001',
  customerName: 'Sharma Traders (demo)',
  issueDate: '2026-12-05',
  dueDate: '2026-12-10',
  supplyType: 'intra_state',
  state: 'sent',
  items: [{ description: 'Board', quantity: 1, unitPrice: 10_000, gstRate: 0, discount: 0 }],
  payments: [],
  ...over,
});

describe('analytics', () => {
  it('lists the months a range touches, across a year end', () => {
    expect(monthsBetween('2026-11-20', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween('2026-12-01', '2026-12-31')).toEqual(['2026-12']);
  });

  it('defaults to the 12 months ending today', () => {
    expect(analyticsRange({}, '2026-03-14')).toEqual({ from: '2025-04-01', to: '2026-03-14' });
    expect(analyticsRange({ from: '2026-01-01', to: '2026-01-31' }, '2026-03-14')).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    });
  });

  it('checks the query', () => {
    expect(analyticsQuerySchema.safeParse({}).success).toBe(true);
    expect(analyticsQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success).toBe(true);
    expect(analyticsQuerySchema.safeParse({ to: '2026-12-31' }).success).toBe(false);
    expect(analyticsQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-05' }).success).toBe(false);
  });

  it('groups overdue invoices by customer and leaves drafts, cancelled and paid invoices out', () => {
    const result = buildAnalytics({
      from: '2026-12-01',
      to: '2026-12-31',
      today: '2026-12-20',
      bills: [],
      invoices: [
        invoice({ number: 'A', customerId: 'c1' }),
        invoice({ number: 'B', customerId: 'c1', dueDate: '2026-12-01', customerName: 'Sharma Traders' }),
        invoice({ number: 'C', customerId: 'c2', customerName: 'Mehta', items: [] }),
        invoice({ number: 'D', state: 'draft' }),
        invoice({ number: 'E', state: 'cancelled' }),
        invoice({ number: 'F', payments: [{ date: '2026-12-06', amount: 10_000 }] }),
      ],
    });
    expect(result.revenue).toEqual({ invoiced: 30_000, invoices: 4, collected: 10_000 });
    expect(result.overdue).toEqual({ amount: 20_000, invoices: 2 });
    expect(result.topOverdueCustomers).toEqual([
      { customerId: 'c1', customerName: 'Sharma Traders (demo)', amount: 20_000, invoices: 2, oldestDaysOverdue: 19 },
    ]);
    expect(result.recentActivity[0]).toMatchObject({ type: 'payment_received', reference: 'F' });
  });
});
