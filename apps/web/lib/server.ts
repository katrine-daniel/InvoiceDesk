import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { apiRequest, SignInRequiredError, type ApiRequest, type ApiResult } from './api';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './session';

/** Where the API is, or undefined in demo mode. */
export function apiUrl(): string | undefined {
  return process.env.INVOICEDESK_API_URL || undefined;
}

/** Sends the browser to renew its access token (or to sign in), and then back to `next`. */
export async function redirectToSignIn(next: string): Promise<never> {
  const jar = await cookies();
  const here = encodeURIComponent(next);
  redirect(jar.has(REFRESH_COOKIE) ? `/auth/refresh?next=${here}` : `/login?next=${here}`);
}

/**
 * Calls the API as the signed-in user. Without a valid access token the browser is sent to refresh it
 * and come back to `next`, so callers only ever see a result.
 */
export async function callApi<T>(
  next: string,
  path: string,
  request: Omit<ApiRequest, 'token'> = {},
): Promise<ApiResult<T>> {
  const url = apiUrl();
  if (!url) return { ok: false, status: 0, message: 'This needs the InvoiceDesk API: set INVOICEDESK_API_URL.' };
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  try {
    return await apiRequest<T>(url, path, { ...request, token });
  } catch (error) {
    if (error instanceof SignInRequiredError) return redirectToSignIn(next);
    throw error;
  }
}

/** Adds `?error=` to a path so the page can show what went wrong after a redirect. */
export function withError(path: string, message: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}error=${encodeURIComponent(message)}`;
}
