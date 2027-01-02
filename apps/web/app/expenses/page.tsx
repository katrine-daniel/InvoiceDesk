import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  formatINR,
  PAYMENT_METHOD_LABELS,
  todayIn,
  type ExpenseCategory,
  type ExpensePage,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { queryString } from '../../lib/api';
import { monthRange } from '../../lib/expenses';
import { formatDate } from '../../lib/format';
import { monthLabel } from '../../lib/dashboard';
import { apiUrl, callApi } from '../../lib/server';
import { deleteExpenseAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; category?: string; search?: string; page?: string; error?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Expenses" active="expenses" />;
  const params = await searchParams;
  // This month unless another is chosen; `month=all` shows every expense.
  const month = params.month === 'all' ? undefined : (params.month ?? todayIn().slice(0, 7));
  const range = month ? monthRange(month) : null;
  const category = EXPENSE_CATEGORIES.includes(params.category as ExpenseCategory)
    ? (params.category as ExpenseCategory)
    : undefined;
  const { search, page, error } = params;
  const here = `/expenses${queryString({ month: params.month, category, search, page })}`;
  const result = await callApi<ExpensePage>(
    here,
    `/expenses${queryString({ from: range?.from, to: range?.to, category, search, page })}`,
  );
  const listHref = (over: { month?: string; category?: string; page?: number }) =>
    `/expenses${queryString({ month: params.month, category, search, ...over })}`;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Expenses"
        active="expenses"
        demo={false}
        actions={
          <Link href="/expenses/new" className={primaryButton}>
            Record expense
          </Link>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {month && !range && <Notice tone="red">That month is not valid; choose one below.</Notice>}

      <form role="search" action="/expenses" className="mb-4 flex flex-wrap items-end gap-2">
        {category && <input type="hidden" name="category" value={category} />}
        <div>
          <label htmlFor="month" className="block text-xs font-medium text-slate-600">
            Month
          </label>
          <input id="month" name="month" type="month" defaultValue={month ?? ''} className={inputClass} />
        </div>
        <div className="min-w-56 flex-1">
          <label htmlFor="search" className="block text-xs font-medium text-slate-600">
            Search payee or description
          </label>
          <input id="search" name="search" type="search" defaultValue={search} className={inputClass} />
        </div>
        <button type="submit" className={secondaryButton}>
          Show
        </button>
        <Link href={listHref({ month: 'all' })} className={secondaryButton}>
          All months
        </Link>
      </form>

      <nav aria-label="Filter by category" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...EXPENSE_CATEGORIES].map((c) => (
          <Link
            key={c ?? 'all'}
            href={listHref({ category: c })}
            aria-current={category === c ? 'page' : undefined}
            className={`rounded-full px-3 py-1 text-sm ${
              category === c ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
            }`}
          >
            {c ? EXPENSE_CATEGORY_LABELS[c] : 'All'}
          </Link>
        ))}
      </nav>

      {!result.ok ? (
        <Notice tone="red">{result.message}</Notice>
      ) : (
        <>
          <section
            aria-label="Totals"
            className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm"
          >
            <p>
              <span className="text-slate-600">{month && range ? monthLabel(month) : 'All months'}: </span>
              <span className="text-lg font-semibold tabular-nums">{formatINR(result.data.amount)}</span>
              <span className="text-slate-500"> in {result.data.total} expenses</span>
            </p>
            {result.data.byCategory.slice(0, 4).map((c) => (
              <p key={c.category} className="text-slate-600">
                {EXPENSE_CATEGORY_LABELS[c.category]}{' '}
                <span className="font-medium tabular-nums text-slate-900">{formatINR(c.amount)}</span>
              </p>
            ))}
          </section>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Paid to · for
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Paid by
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Amount
                  </th>
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.data.data.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(e.date)}</td>
                    <td className="px-4 py-3">{EXPENSE_CATEGORY_LABELS[e.category]}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {[e.payee, e.description].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{PAYMENT_METHOD_LABELS[e.method]}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(e.amount)}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Link href={`/expenses/${e.id}/edit`} className={secondaryButton}>
                          Edit
                        </Link>
                        <form action={deleteExpenseAction}>
                          <input type="hidden" name="id" value={e.id} />
                          <input type="hidden" name="back" value={here} />
                          <button
                            type="submit"
                            className={dangerButton}
                            aria-label={`Delete the expense of ${formatDate(e.date)}`}
                          >
                            Delete
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
                {result.data.data.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      {category || search ? 'No expenses match this filter.' : 'No expenses recorded for this period.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            href={(n) => listHref({ page: n > 1 ? n : undefined })}
          />
        </>
      )}
    </main>
  );
}
