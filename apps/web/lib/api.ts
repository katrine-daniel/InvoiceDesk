/**
 * A small client for the InvoiceDesk API, used by server components and server actions. No React here,
 * so it can be tested on its own.
 */

/** The API refused the access token: the page should refresh it or send the user to sign in. */
export class SignInRequiredError extends Error {
  constructor() {
    super('Sign in required');
  }
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; message: string; errors?: Record<string, string>; billId?: string };

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** JSON-encoded, except FormData (file uploads), which is sent as multipart as it is. */
  token?: string;
  body?: unknown;
  fetchImpl?: typeof fetch;
}

/**
 * Calls `${apiUrl}${path}` with the bearer token. A 401 throws SignInRequiredError (so pages can redirect);
 * every other failure, the network included, comes back as a message fit to show to the user.
 */
export async function apiRequest<T>(
  apiUrl: string,
  path: string,
  { method = 'GET', token, body, fetchImpl = fetch }: ApiRequest = {},
): Promise<ApiResult<T>> {
  if (!token) throw new SignInRequiredError();
  let res: Response;
  const multipart = body instanceof FormData;
  try {
    res = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        // fetch sets the multipart boundary itself.
        ...(body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    return { ok: false, status: 0, message: 'The InvoiceDesk API could not be reached. Try again in a moment.' };
  }
  if (res.status === 401) throw new SignInRequiredError();
  if (res.status === 204) return { ok: true, data: undefined as T };
  const json = (await res.json().catch(() => ({}))) as {
    message?: unknown;
    errors?: Record<string, string>;
    billId?: unknown;
  };
  if (res.ok) return { ok: true, data: json as T };
  const message =
    typeof json.message === 'string'
      ? json.message
      : res.status === 403
        ? 'Your role does not allow this'
        : `Something went wrong (HTTP ${res.status})`;
  return {
    ok: false,
    status: res.status,
    message,
    errors: json.errors,
    ...(typeof json.billId === 'string' ? { billId: json.billId } : {}),
  };
}

/** Builds a query string from the values that are set, e.g. `?status=due&page=2`. */
export function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
