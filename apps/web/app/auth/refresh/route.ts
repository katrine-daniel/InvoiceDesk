import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, refresh, REFRESH_COOKIE, safeNextPath, sessionCookies } from '../../../lib/session';

/**
 * GET /auth/refresh?next=/path — pages cannot set cookies, so when the access token has run out they send
 * the browser here. A new token pair is stored and the browser goes back; without a valid refresh token it
 * goes to the sign-in page.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const next = safeNextPath(request.nextUrl.searchParams.get('next'));
  const apiUrl = process.env.INVOICEDESK_API_URL;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const result = apiUrl && refreshToken ? await refresh(apiUrl, refreshToken) : undefined;

  if (!result?.ok) {
    const response = NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, request.url));
    response.cookies.delete(ACCESS_COOKIE);
    response.cookies.delete(REFRESH_COOKIE);
    return response;
  }
  const response = NextResponse.redirect(new URL(next, request.url));
  for (const cookie of sessionCookies(result.data)) response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}
