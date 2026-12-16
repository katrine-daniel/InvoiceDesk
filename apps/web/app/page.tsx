import { formatINR, INVOICE_STATUSES, type ListInvoicesQuery } from '@invoicedesk/shared';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { AppHeader, InvoiceTable, Notice, Pagination } from '../components/ui';
import { inputClass, primaryButton, secondaryButton } from '../components/styles';
import { listQueryString, loadDashboard, parseListQuery, SignInRequiredError, type Dashboard } from '../lib/data';
import { STATUS_LABELS } from '../lib/format';
import { ACCESS_COOKIE } from '../lib/session';
import { redirectToSignIn } from '../lib/server';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = parseListQuery(await searchParams);
  const here = `/${listQueryString(query)}`;
  const jar = await cookies();
  let dashboard: Dashboard;
  try {
    dashboard = await loadDashboard({
      apiUrl: process.env.INVOICEDESK_API_URL,
      accessToken: jar.get(ACCESS_COOKIE)?.value,
      query,
    });
  } catch (error) {
    if (!(error instanceof SignInRequiredError)) throw error;
    // No valid access token: get a new one with the refresh token, or sign in.
    return redirectToSignIn(here);
  }
  const { source, notice, invoices, summary } = dashboard;
  const demo = source === 'demo';
  const total = Object.values(summary.counts).reduce((a, b) => a + b, 0);
  const tabs = INVOICE_STATUSES.filter((s) => summary.counts[s] > 0 || s === query.status);
  // Links keep the search and filters but start again at page 1.
  const link = (patch: Partial<ListInvoicesQuery>) => `/${listQueryString({ ...query, page: 1, ...patch })}`;
  const filtered = Boolean(query.search || query.status || query.from || query.to || query.customerId);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Invoices"
        active="invoices"
        demo={demo}
        actions={
          !demo && (
            <Link href="/invoices/new" className={primaryButton}>
              New invoice
            </Link>
          )
        }
      />

      {notice && <Notice>{notice}</Notice>}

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
        <Card label="Collected" value={formatINR(summary.collected)} hint="on sent invoices" tone="green" />
        <Card label="Drafts" value={String(summary.counts.draft)} hint="not yet sent" />
      </section>

      <form role="search" action="/" className="mb-4 flex flex-wrap items-end gap-2">
        {query.status && <input type="hidden" name="status" value={query.status} />}
        {query.customerId && <input type="hidden" name="customerId" value={query.customerId} />}
        <div className="min-w-56 flex-1">
          <label htmlFor="search" className="block text-xs font-medium text-slate-600">
            Search number or customer
          </label>
          <input id="search" name="search" type="search" defaultValue={query.search} className={inputClass} />
        </div>
        <div>
          <label htmlFor="from" className="block text-xs font-medium text-slate-600">
            Issued from
          </label>
          <input id="from" name="from" type="date" defaultValue={query.from} className={inputClass} />
        </div>
        <div>
          <label htmlFor="to" className="block text-xs font-medium text-slate-600">
            to
          </label>
          <input id="to" name="to" type="date" defaultValue={query.to} className={inputClass} />
        </div>
        <button type="submit" className={secondaryButton}>
          Search
        </button>
        {filtered && (
          <Link href="/" className="px-2 py-2 text-sm text-indigo-700 hover:underline">
            Clear
          </Link>
        )}
      </form>

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        <Tab href={link({ status: undefined })} active={!query.status} label="All" count={total} />
        {tabs.map((s) => (
          <Tab
            key={s}
            href={link({ status: s })}
            active={query.status === s}
            label={STATUS_LABELS[s]}
            count={summary.counts[s]}
          />
        ))}
      </nav>

      <InvoiceTable
        invoices={invoices.data}
        linked={!demo}
        empty={
          filtered ? (
            'No invoices match these filters.'
          ) : demo ? (
            'No invoices here.'
          ) : (
            <>
              No invoices yet.{' '}
              <Link href="/invoices/new" className="font-medium text-indigo-700 hover:underline">
                Create your first invoice
              </Link>
              .
            </>
          )
        }
      />
      <Pagination
        page={invoices.page}
        totalPages={invoices.totalPages}
        total={invoices.total}
        href={(page) => `/${listQueryString({ ...query, page })}`}
      />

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
