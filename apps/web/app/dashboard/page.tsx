import { formatINR, todayIn, type ActivityItem, type Analytics } from '@invoicedesk/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CashFlowChart, ExpensesChart, OverdueCustomersChart } from '../../components/Charts';
import { inputClass, primaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../components/ui';
import { DASHBOARD_PERIODS, parseDashboardForm, PERIOD_LABELS } from '../../lib/dashboard';
import { formatDate } from '../../lib/format';
import { queryString } from '../../lib/api';
import { apiUrl, callApi } from '../../lib/server';

export const dynamic = 'force-dynamic';

const ACTIVITY_LABELS: Record<ActivityItem['type'], string> = {
  invoice_sent: 'Invoice sent',
  payment_received: 'Payment received',
  bill_saved: 'Bill saved',
  expense_paid: 'Expense paid',
};

function Card({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: 'red' | 'green' }) {
  const color = tone === 'red' ? 'text-red-700' : tone === 'green' ? 'text-emerald-700' : 'text-slate-900';
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums sm:text-2xl ${color}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function Panel({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <h2 className="mb-4 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Where an activity row links to: the bill, the expense's edit page, or the invoice. */
function activityHref(a: ActivityItem): string {
  if (a.type === 'bill_saved') return `/bills/${a.id}`;
  if (a.type === 'expense_paid') return `/expenses/${a.id}/edit`;
  return `/invoices/${a.id}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Activity({ items }: { items: readonly ActivityItem[] }) {
  if (items.length === 0) return <p className="text-sm text-slate-500">No activity in this period.</p>;
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {items.map((a, i) => (
        <li key={`${a.type}-${a.id}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
          <span>
            <span className="font-medium">{ACTIVITY_LABELS[a.type]}</span>{' '}
            <Link href={activityHref(a)} className="text-indigo-700 hover:underline">
              {a.reference ?? 'View'}
            </Link>
            {a.name && <span className="text-slate-600"> · {a.name}</span>}
          </span>
          <span className="text-slate-500">
            <span className="tabular-nums text-slate-900">{formatINR(a.amount)}</span> · {formatDate(a.date)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Dashboard({ data }: { data: Analytics }) {
  const net = data.cashFlow.reduce((sum, m) => sum + m.net, 0);
  return (
    <>
      <section aria-label="Totals" className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card
          label="Invoiced"
          value={formatINR(data.revenue.invoiced)}
          hint={plural(data.revenue.invoices, 'invoice')}
        />
        <Card label="Collected" value={formatINR(data.revenue.collected)} hint="payments in this period" tone="green" />
        <Card
          label="Outstanding"
          value={formatINR(data.outstanding.amount)}
          hint={`${plural(data.outstanding.invoices, 'invoice')} today`}
        />
        <Card
          label="Overdue"
          value={formatINR(data.overdue.amount)}
          hint={`${plural(data.overdue.invoices, 'invoice')} today`}
          tone="red"
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Cash flow" className="lg:col-span-2">
          <CashFlowChart months={data.cashFlow} />
          <p className="mt-3 text-sm text-slate-600">
            Net for the period: <span className="font-medium tabular-nums">{formatINR(net)}</span>
          </p>
        </Panel>
        <Panel title="Top overdue customers">
          <OverdueCustomersChart customers={data.topOverdueCustomers} />
        </Panel>
        <Panel title={`Expenses · ${formatINR(data.expenses.total)}`}>
          <ExpensesChart expenses={data.expenses} />
        </Panel>
        <Panel title="Recent activity" className="lg:col-span-2">
          <Activity items={data.recentActivity} />
        </Panel>
      </div>
    </>
  );
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!apiUrl()) return <NeedsApi title="Dashboard" active="dashboard" />;
  const params = await searchParams;
  const form = parseDashboardForm(params, todayIn('Asia/Kolkata', new Date()));
  const values = form.ok ? form.query : form.values;
  const here = `/dashboard${queryString({ period: form.period, ...(form.period === 'range' ? values : {}) })}`;
  const result = form.ok ? await callApi<Analytics>(here, `/analytics${form.qs}`) : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader title="Dashboard" active="dashboard" demo={false} />

      <form
        method="get"
        className="mb-6 flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      >
        <label className="text-sm">
          <span className="font-medium">Period</span>
          <select name="period" defaultValue={form.period} className={inputClass}>
            {DASHBOARD_PERIODS.map((p) => (
              <option key={p} value={p}>
                {PERIOD_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="font-medium">From</span>
          <input type="date" name="from" defaultValue={values.from ?? ''} className={inputClass} />
        </label>
        <label className="text-sm">
          <span className="font-medium">To</span>
          <input type="date" name="to" defaultValue={values.to ?? ''} className={inputClass} />
        </label>
        <button type="submit" className={primaryButton}>
          Show
        </button>
        <p className="w-full text-xs text-slate-500">
          Dates are used when the period is a custom range (up to a year).
        </p>
      </form>

      {!form.ok && <Notice tone="red">{form.message}</Notice>}
      {result && !result.ok && <Notice tone="red">{result.message}</Notice>}
      {result?.ok && (
        <>
          <p className="mb-6 text-sm text-slate-600">
            {formatDate(result.data.from)} to {formatDate(result.data.to)}. Invoiced counts sent invoices by issue date
            (with GST); money in is payments received, money out is saved bills and expenses. Outstanding and overdue
            are as of today.
          </p>
          <Dashboard data={result.data} />
        </>
      )}
    </main>
  );
}
