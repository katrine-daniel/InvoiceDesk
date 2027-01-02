import {
  listRecurringQuerySchema,
  RECURRING_STATUS_LABELS,
  RECURRING_STATUSES,
  type Page,
  type RecurringInvoiceView,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { RecurringTable } from '../../components/Recurring';
import { inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { apiUrl, callApi } from '../../lib/server';
import { generateDueAction } from './actions';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

/** The query string shared by the page and the API list, leaving out empty values and the first page. */
function listHref(query: { status?: string; search?: string; page?: number }): string {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  if (query.page && query.page > 1) params.set('page', String(query.page));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export default async function RecurringPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (!apiUrl()) return <NeedsApi title="Recurring invoices" active="recurring" />;
  const raw = await searchParams;
  const parsed = listRecurringQuerySchema.safeParse({
    status: typeof raw.status === 'string' ? raw.status : undefined,
    search: typeof raw.search === 'string' ? raw.search : undefined,
    page: typeof raw.page === 'string' ? raw.page : undefined,
  });
  const query = parsed.success ? parsed.data : listRecurringQuerySchema.parse({});
  const result = await callApi<Page<RecurringInvoiceView>>(
    `/recurring${listHref(query)}`,
    `/recurring-invoices${listHref(query)}`,
  );
  const generated = typeof raw.generated === 'string' ? Number(raw.generated) : undefined;
  const error = typeof raw.error === 'string' ? raw.error : undefined;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Recurring invoices"
        active="recurring"
        demo={false}
        actions={
          <>
            <form action={generateDueAction}>
              <button type="submit" className={secondaryButton}>
                Write due drafts now
              </button>
            </form>
            <Link href="/recurring/new" className={primaryButton}>
              New schedule
            </Link>
          </>
        }
      />
      {!parsed.success && <Notice tone="red">That filter is not valid; showing every schedule.</Notice>}
      {error && <Notice tone="red">{error}</Notice>}
      {generated !== undefined && Number.isInteger(generated) && (
        <Notice tone="green">
          {generated === 0
            ? 'No schedule had an invoice due.'
            : `${generated} draft invoice${generated === 1 ? '' : 's'} written. Check and send them from the invoice list.`}
        </Notice>
      )}

      <form action="/recurring" className="mb-4 flex flex-wrap items-end gap-2">
        {query.status && <input type="hidden" name="status" value={query.status} />}
        <label className="text-sm font-medium text-slate-700">
          Search
          <input name="search" defaultValue={query.search ?? ''} placeholder="Customer" className={inputClass} />
        </label>
        <button type="submit" className={secondaryButton}>
          Search
        </button>
      </form>

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...RECURRING_STATUSES].map((status) => (
          <Link
            key={status ?? 'all'}
            href={`/recurring${listHref({ status, search: query.search })}`}
            aria-current={query.status === status ? 'page' : undefined}
            className={`rounded-full px-3 py-1 text-sm ${
              query.status === status ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
            }`}
          >
            {status ? RECURRING_STATUS_LABELS[status] : 'All'}
          </Link>
        ))}
      </nav>

      {!result.ok ? (
        <Notice tone="red">{result.message}</Notice>
      ) : (
        <>
          <RecurringTable
            schedules={result.data.data}
            empty={
              query.status || query.search
                ? 'No schedules match this filter.'
                : 'No recurring invoices yet. Set one up for customers you bill the same amount regularly.'
            }
          />
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            href={(page) => `/recurring${listHref({ ...query, page })}`}
          />
        </>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Amounts include GST. Each date of a schedule becomes one draft invoice, written by the daily jobs (when turned
        on) or with the button above; drafts are checked and sent from the invoice list.
      </p>
    </main>
  );
}
