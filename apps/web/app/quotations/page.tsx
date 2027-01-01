import {
  listQuotationsQuerySchema,
  QUOTATION_STATUS_LABELS,
  QUOTATION_STATUSES,
  type Page,
  type QuotationView,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { QuotationTable } from '../../components/Quotations';
import { primaryButton, inputClass, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { apiUrl, callApi } from '../../lib/server';

export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

/** The list's query string, leaving out empty values and the first page. */
function listHref(query: { status?: string; search?: string; page?: number }): string {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  if (query.page && query.page > 1) params.set('page', String(query.page));
  const qs = params.toString();
  return `/quotations${qs ? `?${qs}` : ''}`;
}

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (!apiUrl()) return <NeedsApi title="Quotations" active="quotations" />;
  const raw = await searchParams;
  const parsed = listQuotationsQuerySchema.safeParse({
    status: typeof raw.status === 'string' ? raw.status : undefined,
    search: typeof raw.search === 'string' ? raw.search : undefined,
    page: typeof raw.page === 'string' ? raw.page : undefined,
  });
  const query = parsed.success ? parsed.data : listQuotationsQuerySchema.parse({});
  // The page and the API list share their path and query string.
  const href = listHref(query);
  const result = await callApi<Page<QuotationView>>(href, href);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Quotations"
        active="quotations"
        demo={false}
        actions={
          <Link href="/quotations/new" className={primaryButton}>
            New quotation
          </Link>
        }
      />
      {!parsed.success && <Notice tone="red">That filter is not valid; showing every quotation.</Notice>}

      <form action="/quotations" className="mb-4 flex flex-wrap items-end gap-2">
        {query.status && <input type="hidden" name="status" value={query.status} />}
        <label className="text-sm font-medium text-slate-700">
          Search
          <input
            name="search"
            defaultValue={query.search ?? ''}
            placeholder="Number or customer"
            className={inputClass}
          />
        </label>
        <button type="submit" className={secondaryButton}>
          Search
        </button>
      </form>

      <nav aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...QUOTATION_STATUSES].map((status) => (
          <Link
            key={status ?? 'all'}
            href={listHref({ status, search: query.search })}
            aria-current={query.status === status ? 'page' : undefined}
            className={`rounded-full px-3 py-1 text-sm ${
              query.status === status ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
            }`}
          >
            {status ? QUOTATION_STATUS_LABELS[status] : 'All'}
          </Link>
        ))}
      </nav>

      {!result.ok ? (
        <Notice tone="red">{result.message}</Notice>
      ) : (
        <>
          <QuotationTable
            quotations={result.data.data}
            empty={
              query.status || query.search
                ? 'No quotations match this filter.'
                : 'No quotations yet. Write one to offer prices before invoicing.'
            }
          />
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            href={(page) => listHref({ ...query, page })}
          />
        </>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Amounts include GST. A sent quotation shows as expired after its last valid day.
      </p>
    </main>
  );
}
