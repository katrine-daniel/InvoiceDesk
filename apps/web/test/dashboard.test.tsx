import type { CashFlowMonth, OverdueCustomer } from '@invoicedesk/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CashFlowChart, ExpensesChart, OverdueCustomersChart } from '../components/Charts';
import { barPercent, monthLabel, parseDashboardForm } from '../lib/dashboard';

describe('dashboard form', () => {
  it('defaults to the last 12 months, like the API', () => {
    expect(parseDashboardForm({}, '2026-12-27')).toEqual({
      ok: true,
      period: '12m',
      query: { from: '2026-01-01', to: '2026-12-27' },
      qs: '?from=2026-01-01&to=2026-12-27',
    });
  });

  it('works out quick periods across a year end', () => {
    expect(parseDashboardForm({ period: '3m' }, '2027-01-15')).toMatchObject({ query: { from: '2026-11-01' } });
    expect(parseDashboardForm({ period: '6m' }, '2027-01-15')).toMatchObject({ query: { from: '2026-08-01' } });
  });

  it('starts the financial year on 1 April', () => {
    expect(parseDashboardForm({ period: 'fy' }, '2026-12-27')).toMatchObject({ query: { from: '2026-04-01' } });
    expect(parseDashboardForm({ period: 'fy' }, '2027-02-10')).toMatchObject({ query: { from: '2026-04-01' } });
    expect(parseDashboardForm({ period: 'fy' }, '2026-04-01')).toMatchObject({ query: { from: '2026-04-01' } });
  });

  it('uses typed dates only for a custom range', () => {
    expect(parseDashboardForm({ period: 'range', from: '2026-06-01', to: '2026-06-30' }, '2026-12-27')).toMatchObject({
      ok: true,
      period: 'range',
      qs: '?from=2026-06-01&to=2026-06-30',
    });
    expect(parseDashboardForm({ period: '3m', from: '2020-01-01', to: '2020-02-01' }, '2026-12-27')).toMatchObject({
      query: { from: '2026-10-01', to: '2026-12-27' },
    });
    expect(parseDashboardForm({ period: 'bogus' }, '2026-12-27')).toMatchObject({ period: '12m' });
  });

  it('explains a bad range and keeps what was typed', () => {
    expect(parseDashboardForm({ period: 'range', from: '2025-01-01', to: '2026-06-30' }, '2026-12-27')).toEqual({
      ok: false,
      period: 'range',
      message: 'Analytics cover at most one year',
      values: { from: '2025-01-01', to: '2026-06-30' },
    });
    expect(parseDashboardForm({ period: 'range', from: '2026-01-01' }, '2026-12-27')).toMatchObject({ ok: false });
  });
});

describe('chart helpers', () => {
  it('labels months and scales bars', () => {
    expect(monthLabel('2026-12')).toBe('Dec 26');
    expect(barPercent(50, 200)).toBe(25);
    expect(barPercent(1, 10_000)).toBe(2);
    expect(barPercent(0, 100)).toBe(0);
    expect(barPercent(5, 0)).toBe(0);
  });
});

describe('charts', () => {
  const months: CashFlowMonth[] = [
    { month: '2026-11', moneyIn: 100_000, moneyOut: 50_000, net: 50_000 },
    { month: '2026-12', moneyIn: 0, moneyOut: 20_000, net: -20_000 },
  ];

  it('draws cash flow bars with a table for screen readers', () => {
    const html = renderToStaticMarkup(<CashFlowChart months={months} />);
    expect(html).toContain('height:100%');
    expect(html).toContain('height:50%');
    expect(html).toContain('Nov 26');
    expect(html).toContain('<caption>Monthly cash flow</caption>');
    expect(html).toContain('-₹200.00');
  });

  it('says so when there is no cash flow', () => {
    const empty = months.map((m) => ({ ...m, moneyIn: 0, moneyOut: 0, net: 0 }));
    expect(renderToStaticMarkup(<CashFlowChart months={empty} />)).toContain('No money in or out');
  });

  it('links overdue customers to their overdue invoices', () => {
    const customers: OverdueCustomer[] = [
      { customerId: 'cus_1', customerName: 'Sharma Traders', amount: 200_000, invoices: 2, oldestDaysOverdue: 30 },
      { customerId: null, customerName: 'Walk-in', amount: 50_000, invoices: 1, oldestDaysOverdue: 1 },
    ];
    const html = renderToStaticMarkup(<OverdueCustomersChart customers={customers} />);
    expect(html).toContain('href="/?status=overdue&amp;customerId=cus_1"');
    expect(html).toContain('width:25%');
    expect(html).toContain('1 invoice · oldest 1 day overdue');
    expect(renderToStaticMarkup(<OverdueCustomersChart customers={[]} />)).toContain('Nothing is overdue.');
  });
});

describe('expenses chart', () => {
  it('shows each month as a bar linking to its expenses, and the largest categories', () => {
    const html = renderToStaticMarkup(
      <ExpensesChart
        expenses={{
          total: 30_000_00,
          byMonth: [
            { month: '2026-11', amount: 5_000_00 },
            { month: '2026-12', amount: 25_000_00 },
          ],
          byCategory: [
            { category: 'rent', amount: 25_000_00, count: 1 },
            { category: 'travel', amount: 5_000_00, count: 3 },
          ],
        }}
      />,
    );
    expect(html).toContain('href="/expenses?month=2026-12"');
    expect(html).toContain('width:20%');
    expect(html).toContain('Rent');
    expect(html).toContain('Travel and fuel');
  });

  it('says when there were no expenses', () => {
    const html = renderToStaticMarkup(<ExpensesChart expenses={{ total: 0, byMonth: [], byCategory: [] }} />);
    expect(html).toContain('No expenses in this period.');
  });
});
