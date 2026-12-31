import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './session';

export interface ApiFile {
  /** API path with its query, e.g. `/reports/gst/pdf?month=2026-12`. */
  path: string;
  /** Page to come back to after signing in again. */
  here: string;
  contentType: string;
  /** Used when the API sends no file name. */
  fallbackName: string;
  /** Shown when the API answers with an error. */
  failure: string;
}

/**
 * Fetches a generated file from the API with the signed-in user's token (the browser never holds the token
 * itself) and sends it on as a download. A missing or expired token goes to renew it, or to sign in.
 */
export async function proxyApiFile(request: NextRequest, file: ApiFile): Promise<NextResponse> {
  const apiUrl = process.env.INVOICEDESK_API_URL;
  if (!apiUrl) return new NextResponse('This needs the InvoiceDesk API.', { status: 404 });
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const signIn = () => {
    const target = request.cookies.has(REFRESH_COOKIE) ? '/auth/refresh' : '/login';
    return NextResponse.redirect(new URL(`${target}?next=${encodeURIComponent(file.here)}`, request.url));
  };
  if (!token) return signIn();

  let res: Response;
  try {
    res = await fetch(`${apiUrl.replace(/\/+$/, '')}${file.path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return new NextResponse('The InvoiceDesk API could not be reached.', { status: 502 });
  }
  if (res.status === 401) return signIn();
  if (!res.ok) return new NextResponse(file.failure, { status: res.status });
  return new NextResponse(res.body, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename="${file.fallbackName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
