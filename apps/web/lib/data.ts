import {
  invoiceView,
  summarize,
  todayIn,
  type InvoiceSummary,
  type InvoiceView,
  type ISODate,
} from '@invoicedesk/shared';
import { demoInvoices } from './demo';

export interface Dashboard {
  /** Where the numbers came from: the InvoiceDesk API, or built-in demo data. */
  source: 'api' | 'demo';
  /** Why demo data is shown, when the API was configured but could not be used. */
  notice?: string;
  invoices: InvoiceView[];
  summary: InvoiceSummary;
}

interface Options {
  /** Base URL of the API, e.g. http://localhost:4000/api. Without it the page shows demo data. */
  apiUrl?: string;
  today?: ISODate;
  fetchImpl?: typeof fetch;
}

export async function loadDashboard({
  apiUrl,
  today = todayIn(),
  fetchImpl = fetch,
}: Options = {}): Promise<Dashboard> {
  if (apiUrl) {
    try {
      const base = apiUrl.replace(/\/+$/, '');
      const [invoices, summary] = await Promise.all([
        getJson<InvoiceView[]>(fetchImpl, `${base}/invoices?today=${today}`),
        getJson<InvoiceSummary>(fetchImpl, `${base}/invoices/summary?today=${today}`),
      ]);
      return { source: 'api', invoices, summary };
    } catch (error) {
      return {
        ...demo(today),
        notice: `The API could not be reached (${(error as Error).message}), so demo data is shown.`,
      };
    }
  }
  return demo(today);
}

function demo(today: ISODate): Dashboard {
  const invoices = demoInvoices(today);
  return { source: 'demo', invoices: invoices.map((i) => invoiceView(i, today)), summary: summarize(invoices, today) };
}

async function getJson<T>(fetchImpl: typeof fetch, url: string): Promise<T> {
  const res = await fetchImpl(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}
