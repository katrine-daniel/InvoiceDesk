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

/** The API refused the access token: the page should refresh it or send the user to sign in. */
export class SignInRequiredError extends Error {
  constructor() {
    super('Sign in required');
  }
}

interface Options {
  /** Base URL of the API, e.g. http://localhost:4000/api. Without it the page shows demo data. */
  apiUrl?: string;
  /** The signed-in user's access token, sent as a bearer token. */
  accessToken?: string;
  today?: ISODate;
  fetchImpl?: typeof fetch;
}

export async function loadDashboard({
  apiUrl,
  accessToken,
  today = todayIn(),
  fetchImpl = fetch,
}: Options = {}): Promise<Dashboard> {
  if (apiUrl) {
    if (!accessToken) throw new SignInRequiredError();
    const headers = { Authorization: `Bearer ${accessToken}` };
    try {
      const base = apiUrl.replace(/\/+$/, '');
      const [invoices, summary] = await Promise.all([
        getJson<InvoiceView[]>(fetchImpl, `${base}/invoices?today=${today}`, headers),
        getJson<InvoiceSummary>(fetchImpl, `${base}/invoices/summary?today=${today}`, headers),
      ]);
      return { source: 'api', invoices, summary };
    } catch (error) {
      if (error instanceof SignInRequiredError) throw error;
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

async function getJson<T>(fetchImpl: typeof fetch, url: string, headers: Record<string, string>): Promise<T> {
  const res = await fetchImpl(url, { cache: 'no-store', headers });
  if (res.status === 401) throw new SignInRequiredError();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}
