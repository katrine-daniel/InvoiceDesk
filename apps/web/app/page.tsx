import { formatINR, INVOICE_STATUSES, isInvoiceStatus, type InvoiceStatus } from '@invoicedesk/shared';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { StatusBadge } from '../components/StatusBadge';
import { loadDashboard, SignInRequiredError, type Dashboard } from '../lib/data';
import { formatDate, STATUS_LABELS } from '../lib/format';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../lib/session';
import { logoutAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: requested } = await searchParams;
  const status: InvoiceStatus | undefined = requested && isInvoiceStatus(requested) ? requested : undefined;
  const jar = await cookies();
  let dashboard: Dashboard;
  try {
    dashboard = await loadDashboard({
      apiUrl: process.env.INVOICEDESK_API_URL,
      accessToken: jar.get(ACCESS_COOKIE)?.value,
    });
  } catch (error) {
    if (!(error instanceof SignInRequiredError)) throw error;
    // No valid access token: get a new one with the refresh token, or sign in.
    const here = encodeURIComponent(status ? `/?status=${status}` : '/');
    redirect(jar.has(REFRESH_COOKIE) ? `/auth/refresh?next=${here}` : `/login?next=${here}`);
  }
  const { source, notice, invoices, summary } = dashboard;
  const shown = status ? invoices.filter((i) => i.status === status) : invoices;
  const tabs = INVOICE_STATUSES.filter((s) => summary.counts[s] > 0 || s === status);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold tracking-wide text-indigo-600">INVOICEDESK</p>
          <h1 className="text-2xl font-bold sm:text-3xl">Invoices</h1>
        </div>
        {source === 'demo' && (
          <span className="rounded-md bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
            Demo data · fictional business
          </span>
        )}
        {source === 'api' && (
          <form action={logoutAction}>
            <button
              type="submit"
              className="rounded-md px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-100"
            >
              Sign out
            </button>
          </form>
        )}
      </header>

      {notice && (
        <p className="mb-6 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{notice}</p>
      )}

      <section aria-label="Summary" className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card
          label="Outstanding"
          value={formatINR(summary.outstanding)}
          hint={`${summary.counts.due + summary.counts.partially_paid + summary.counts.overdue} open invoices`}
        />
        <Card
          label="Overdue"
          value={formatINR(summary.overdue)}
          hint={`${summary.counts.overdue} past due date`}
          tone="red"
        />
        <Card label="Collected" value={formatINR(summary.collected)} hint="on issued invoices" tone="green" />
        <Card label="Drafts" value={String(summary.counts.draft)} hint="not yet sent" />
      </section>

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        <Tab href="/" active={!status} label="All" count={invoices.length} />
        {tabs.map((s) => (
          <Tab
            key={s}
            href={`/?status=${s}`}
            active={status === s}
            label={STATUS_LABELS[s]}
            count={summary.counts[s]}
          />
        ))}
      </nav>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3">
                Invoice
              </th>
              <th scope="col" className="px-4 py-3">
                Customer
              </th>
              <th scope="col" className="px-4 py-3">
                Issued
              </th>
              <th scope="col" className="px-4 py-3">
                Due
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Total
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Balance
              </th>
              <th scope="col" className="px-4 py-3">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((inv) => (
              <tr key={inv.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-3 font-medium">{inv.number}</td>
                <td className="px-4 py-3">{inv.customerName}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(inv.issueDate)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(inv.dueDate)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatINR(inv.totals.total)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                  {inv.balanceDue > 0 ? formatINR(inv.balanceDue) : '—'}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={inv.status} daysOverdue={inv.daysOverdue} />
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  No invoices here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Amounts include GST. Status is worked out from the due date and payments received.
      </p>
    </main>
  );
}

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

function Tab({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset ${
        active
          ? 'bg-indigo-600 text-white ring-indigo-600'
          : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-100'
      }`}
    >
      {label} <span className={active ? 'text-indigo-100' : 'text-slate-400'}>{count}</span>
    </Link>
  );
}
