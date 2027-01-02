import {
  EXPENSE_CATEGORY_LABELS,
  formatINR,
  type Analytics,
  type CashFlowMonth,
  type OverdueCustomer,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { barPercent, monthLabel } from '../lib/dashboard';

/**
 * Monthly money in (green) and out (red) as paired bars. Plain HTML and CSS, so it renders on the server
 * and needs no chart library; a visually hidden table carries the same figures for screen readers.
 */
export function CashFlowChart({ months }: { months: readonly CashFlowMonth[] }) {
  const max = Math.max(0, ...months.flatMap((m) => [m.moneyIn, m.moneyOut]));
  if (max === 0) return <p className="py-8 text-center text-sm text-slate-500">No money in or out in this period.</p>;
  return (
    <figure>
      <div className="overflow-x-auto" aria-hidden="true">
        <div className="flex h-48 min-w-max items-end gap-3 border-b border-slate-200 px-1 sm:gap-4">
          {months.map((m) => (
            <div key={m.month} className="flex h-full w-10 flex-col items-center justify-end sm:w-12">
              <div className="flex h-full w-full items-end justify-center gap-1">
                <div
                  className="w-1/2 rounded-t bg-emerald-500"
                  style={{ height: `${barPercent(m.moneyIn, max)}%` }}
                  title={`In ${formatINR(m.moneyIn)}`}
                />
                <div
                  className="w-1/2 rounded-t bg-rose-400"
                  style={{ height: `${barPercent(m.moneyOut, max)}%` }}
                  title={`Out ${formatINR(m.moneyOut)}`}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="flex min-w-max gap-3 px-1 pt-1 sm:gap-4">
          {months.map((m) => (
            <span key={m.month} className="w-10 text-center text-xs text-slate-500 sm:w-12">
              {monthLabel(m.month)}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="mt-3 flex gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded-sm bg-emerald-500" /> Money in
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded-sm bg-rose-400" /> Money out
        </span>
      </figcaption>
      <table className="sr-only">
        <caption>Monthly cash flow</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Money in</th>
            <th scope="col">Money out</th>
            <th scope="col">Net</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row">{monthLabel(m.month)}</th>
              <td>{formatINR(m.moneyIn)}</td>
              <td>{formatINR(m.moneyOut)}</td>
              <td>{formatINR(m.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Customers with the most overdue money, as horizontal bars linking to their overdue invoices. */
export function OverdueCustomersChart({ customers }: { customers: readonly OverdueCustomer[] }) {
  if (customers.length === 0) return <p className="py-8 text-center text-sm text-slate-500">Nothing is overdue.</p>;
  const max = Math.max(...customers.map((c) => c.amount));
  return (
    <ul className="space-y-3">
      {customers.map((c) => (
        <li key={c.customerId ?? c.customerName}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            {c.customerId ? (
              <Link
                href={`/?status=overdue&customerId=${encodeURIComponent(c.customerId)}`}
                className="font-medium text-indigo-700 hover:underline"
              >
                {c.customerName}
              </Link>
            ) : (
              <span className="font-medium">{c.customerName}</span>
            )}
            <span className="tabular-nums">{formatINR(c.amount)}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden="true">
            <div className="h-2 rounded-full bg-red-500" style={{ width: `${barPercent(c.amount, max)}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {c.invoices} invoice{c.invoices === 1 ? '' : 's'} · oldest {c.oldestDaysOverdue} day
            {c.oldestDaysOverdue === 1 ? '' : 's'} overdue
          </p>
        </li>
      ))}
    </ul>
  );
}

/**
 * Expenses per month as horizontal bars, each month linking to its expense list, with the largest categories of
 * the period below.
 */
export function ExpensesChart({ expenses }: { expenses: Analytics['expenses'] }) {
  if (expenses.total === 0)
    return <p className="py-8 text-center text-sm text-slate-500">No expenses in this period.</p>;
  const max = Math.max(...expenses.byMonth.map((m) => m.amount));
  return (
    <div>
      <ul className="space-y-2">
        {expenses.byMonth.map((m) => (
          <li key={m.month} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-2 text-sm">
            <Link href={`/expenses?month=${m.month}`} className="text-indigo-700 hover:underline">
              {monthLabel(m.month)}
            </Link>
            <div className="h-2 rounded-full bg-slate-100" aria-hidden="true">
              <div className="h-2 rounded-full bg-rose-400" style={{ width: `${barPercent(m.amount, max)}%` }} />
            </div>
            <span className="tabular-nums">{formatINR(m.amount)}</span>
          </li>
        ))}
      </ul>
      <h3 className="mt-4 mb-1 text-sm font-semibold text-slate-700">Largest categories</h3>
      <ul className="space-y-1 text-sm text-slate-600">
        {expenses.byCategory.slice(0, 3).map((c) => (
          <li key={c.category} className="flex justify-between gap-2">
            <span>{EXPENSE_CATEGORY_LABELS[c.category]}</span>
            <span className="tabular-nums text-slate-900">{formatINR(c.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
