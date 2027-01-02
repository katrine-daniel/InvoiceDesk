import { z } from 'zod';
import { isValidISODate } from './dates';
import { invoiceTotals } from './gst';
import { balanceDue, daysOverdue, invoiceStatus } from './status';
import type { BillRecord } from './bills';
import { expenseCategoryTotals, type Expense, type ExpenseCategoryTotal } from './expenses';
import type { Invoice, ISODate, Paise } from './types';

/**
 * Dashboard analytics: revenue and cash flow for a period, plus what is owed today. Revenue counts sent
 * invoices by issue date; money in is payments by payment date; money out is saved bills by bill date and
 * expenses by the date they were paid.
 */

const MAX_ANALYTICS_DAYS = 366;

/** GET /analytics: an optional `from`/`to` range of up to a year; without one, the last 12 months. */
export const analyticsQuerySchema = z
  .object({
    from: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
    to: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (!q.from !== !q.to) {
      ctx.addIssue({ code: 'custom', message: 'Send both from and to, or neither', path: [q.from ? 'to' : 'from'] });
      return;
    }
    if (q.from && q.to) {
      const days = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000;
      if (days < 0) ctx.addIssue({ code: 'custom', message: 'from must not be after to', path: ['from'] });
      else if (days >= MAX_ANALYTICS_DAYS)
        ctx.addIssue({ code: 'custom', message: 'Analytics cover at most one year', path: ['to'] });
    }
  });
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

/** The range a valid query asks for; by default the first day of the month 11 months ago up to today. */
export function analyticsRange(query: AnalyticsQuery, today: ISODate): { from: ISODate; to: ISODate } {
  if (query.from && query.to) return { from: query.from, to: query.to };
  const [y, m] = today.split('-').map(Number) as [number, number];
  const start = new Date(Date.UTC(y, m - 12, 1));
  return { from: start.toISOString().slice(0, 10), to: today };
}

export interface CashFlowMonth {
  /** YYYY-MM */
  month: string;
  moneyIn: Paise;
  moneyOut: Paise;
  net: Paise;
}

export interface OverdueCustomer {
  customerId: string | null;
  customerName: string;
  amount: Paise;
  invoices: number;
  oldestDaysOverdue: number;
}

export type ActivityType = 'invoice_sent' | 'payment_received' | 'bill_saved' | 'expense_paid';

export interface ActivityItem {
  type: ActivityType;
  date: ISODate;
  /** Invoice id for invoices and payments, bill id for bills, expense id for expenses. */
  id: string;
  /** Invoice number, or the bill number when there is one. */
  reference: string | null;
  /** Customer, vendor or payee name. */
  name: string | null;
  amount: Paise;
}

export interface Analytics {
  from: ISODate;
  to: ISODate;
  today: ISODate;
  /** Sent invoices issued in the period (total with GST) and payments received in it. */
  revenue: { invoiced: Paise; invoices: number; collected: Paise };
  /** Owed today on all sent invoices, whatever the period. */
  outstanding: { amount: Paise; invoices: number };
  overdue: { amount: Paise; invoices: number };
  /** One entry per calendar month the period touches, oldest first. */
  cashFlow: CashFlowMonth[];
  topOverdueCustomers: OverdueCustomer[];
  /** Newest first. */
  recentActivity: ActivityItem[];
  /** Expenses paid in the period: the total, one entry per month (oldest first) and per category. */
  expenses: { total: Paise; byMonth: { month: string; amount: Paise }[]; byCategory: ExpenseCategoryTotal[] };
}

export interface AnalyticsInput {
  from: ISODate;
  to: ISODate;
  today: ISODate;
  invoices: readonly Invoice[];
  bills: readonly BillRecord[];
  expenses?: readonly Expense[];
  topCustomers?: number;
  activityLimit?: number;
}

/** Every YYYY-MM from the month of `from` to the month of `to`. */
export function monthsBetween(from: ISODate, to: ISODate): string[] {
  const months: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const end = to.slice(0, 7);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > end) break;
    months.push(month);
    if (++m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function buildAnalytics(input: AnalyticsInput): Analytics {
  const { from, to, today, invoices, bills, expenses = [], topCustomers = 5, activityLimit = 10 } = input;
  const inRange = (d: ISODate | null): d is ISODate => d !== null && d >= from && d <= to;

  const cash = new Map(monthsBetween(from, to).map((month) => [month, { moneyIn: 0, moneyOut: 0 }]));
  const revenue = { invoiced: 0, invoices: 0, collected: 0 };
  const outstanding = { amount: 0, invoices: 0 };
  const overdue = { amount: 0, invoices: 0 };
  const customers = new Map<string, OverdueCustomer>();
  const activity: ActivityItem[] = [];

  for (const invoice of invoices) {
    if (invoice.state !== 'sent') continue;
    if (inRange(invoice.issueDate)) {
      const total = invoiceTotals(invoice.items, invoice.supplyType).total;
      revenue.invoiced += total;
      revenue.invoices += 1;
      activity.push({
        type: 'invoice_sent',
        date: invoice.issueDate,
        id: invoice.id,
        reference: invoice.number,
        name: invoice.customerName,
        amount: total,
      });
    }
    for (const payment of invoice.payments) {
      if (!inRange(payment.date)) continue;
      revenue.collected += payment.amount;
      cash.get(payment.date.slice(0, 7))!.moneyIn += payment.amount;
      activity.push({
        type: 'payment_received',
        date: payment.date,
        id: invoice.id,
        reference: invoice.number,
        name: invoice.customerName,
        amount: payment.amount,
      });
    }

    const balance = balanceDue(invoice);
    if (balance === 0) continue;
    outstanding.amount += balance;
    outstanding.invoices += 1;
    if (invoiceStatus(invoice, today) !== 'overdue') continue;
    overdue.amount += balance;
    overdue.invoices += 1;
    const key = invoice.customerId ?? `name:${invoice.customerName}`;
    const days = daysOverdue(invoice, today);
    const row = customers.get(key);
    if (row) {
      row.amount += balance;
      row.invoices += 1;
      row.oldestDaysOverdue = Math.max(row.oldestDaysOverdue, days);
    } else {
      customers.set(key, {
        customerId: invoice.customerId ?? null,
        customerName: invoice.customerName,
        amount: balance,
        invoices: 1,
        oldestDaysOverdue: days,
      });
    }
  }

  for (const bill of bills) {
    if (bill.status !== 'saved' || !inRange(bill.billDate)) continue;
    const total = bill.total ?? 0;
    cash.get(bill.billDate.slice(0, 7))!.moneyOut += total;
    activity.push({
      type: 'bill_saved',
      date: bill.billDate,
      id: bill.id,
      reference: bill.billNumber,
      name: bill.vendorName,
      amount: total,
    });
  }

  const spent = new Map(monthsBetween(from, to).map((month) => [month, 0]));
  const paidExpenses = expenses.filter((e) => inRange(e.date));
  for (const expense of paidExpenses) {
    const month = expense.date.slice(0, 7);
    cash.get(month)!.moneyOut += expense.amount;
    spent.set(month, spent.get(month)! + expense.amount);
    activity.push({
      type: 'expense_paid',
      date: expense.date,
      id: expense.id,
      reference: null,
      name: expense.payee,
      amount: expense.amount,
    });
  }

  return {
    from,
    to,
    today,
    revenue,
    outstanding,
    overdue,
    cashFlow: [...cash].map(([month, c]) => ({ month, ...c, net: c.moneyIn - c.moneyOut })),
    topOverdueCustomers: [...customers.values()]
      .sort((a, b) => b.amount - a.amount || a.customerName.localeCompare(b.customerName))
      .slice(0, topCustomers),
    recentActivity: activity.sort((a, b) => b.date.localeCompare(a.date)).slice(0, activityLimit),
    expenses: {
      total: paidExpenses.reduce((sum, e) => sum + e.amount, 0),
      byMonth: [...spent].map(([month, amount]) => ({ month, amount })),
      byCategory: expenseCategoryTotals(paidExpenses),
    },
  };
}
