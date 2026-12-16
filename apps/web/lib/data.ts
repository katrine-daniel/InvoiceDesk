import {
  invoiceView,
  listInvoicesQuerySchema,
  queryInvoiceViews,
  summarize,
  todayIn,
  type InvoiceSummary,
  type InvoiceView,
  type ISODate,
  type ListInvoicesQuery,
  type Page,
} from '@invoicedesk/shared';
import { apiRequest, queryString, SignInRequiredError } from './api';
import { demoInvoices } from './demo';

export { SignInRequiredError } from './api';

export interface Dashboard {
  /** Where the numbers came from: the InvoiceDesk API, or built-in demo data. */
  source: 'api' | 'demo';
  /** Why demo data is shown, when the API was configured but could not be used. */
  notice?: string;
  /** The page of invoices asked for. */
  invoices: Page<InvoiceView>;
  /** Totals and counts over every invoice, not only this page. */
  summary: InvoiceSummary;
}

interface Options {
  /** Base URL of the API, e.g. http://localhost:4000/api. Without it the page shows demo data. */
  apiUrl?: string;
  /** The signed-in user's access token, sent as a bearer token. */
  accessToken?: string;
  /** Search, filters and page; defaults to the first page of everything. */
  query?: ListInvoicesQuery;
  today?: ISODate;
  fetchImpl?: typeof fetch;
}

/** Reads search, filter and page from the URL; anything invalid falls back to the defaults. */
export function parseListQuery(params: Record<string, string | string[] | undefined>): ListInvoicesQuery {
  const single = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
  );
  const parsed = listInvoicesQuerySchema.safeParse(single);
  if (parsed.success) return parsed.data;
  // Keep the valid parts (for example the search) and drop only the broken ones.
  const bad = new Set(parsed.error.issues.map((issue) => String(issue.path[0])));
  const kept = Object.fromEntries(Object.entries(single).filter(([key]) => !bad.has(key)));
  return listInvoicesQuerySchema.safeParse(kept).data ?? listInvoicesQuerySchema.parse({});
}

/** The query string the API (and the page links) use for a list query; defaults are left out. */
export function listQueryString(query: Partial<ListInvoicesQuery>, today?: ISODate): string {
  return queryString({
    status: query.status,
    search: query.search,
    customerId: query.customerId,
    from: query.from,
    to: query.to,
    sort: query.sort && query.sort !== 'issueDate' ? query.sort : undefined,
    order: query.order && query.order !== 'desc' ? query.order : undefined,
    page: query.page && query.page > 1 ? query.page : undefined,
    pageSize: query.pageSize && query.pageSize !== 20 ? query.pageSize : undefined,
    today,
  });
}

export async function loadDashboard({
  apiUrl,
  accessToken,
  query = listInvoicesQuerySchema.parse({}),
  today = todayIn(),
  fetchImpl = fetch,
}: Options = {}): Promise<Dashboard> {
  if (!apiUrl) return demo(today, query);
  if (!accessToken) throw new SignInRequiredError();
  const [invoices, summary] = await Promise.all([
    apiRequest<Page<InvoiceView>>(apiUrl, `/invoices${listQueryString(query, today)}`, {
      token: accessToken,
      fetchImpl,
    }),
    apiRequest<InvoiceSummary>(apiUrl, `/invoices/summary${queryString({ today })}`, {
      token: accessToken,
      fetchImpl,
    }),
  ]);
  if (invoices.ok && summary.ok) return { source: 'api', invoices: invoices.data, summary: summary.data };
  const failed = !invoices.ok ? invoices : !summary.ok ? summary : undefined;
  const reason = failed && (failed.status === 0 ? 'no answer' : `HTTP ${failed.status}`);
  return { ...demo(today, query), notice: `The API could not be used (${reason}), so demo data is shown.` };
}

function demo(today: ISODate, query: ListInvoicesQuery): Dashboard {
  const invoices = demoInvoices(today);
  const views = invoices.map((i) => invoiceView(i, today));
  return { source: 'demo', invoices: queryInvoiceViews(views, query), summary: summarize(invoices, today) };
}
