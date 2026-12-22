import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../../../../lib/session';

/**
 * GET /bills/:id/document — the uploaded PDF, fetched from the API with the signed-in user's token (the
 * browser never holds the token itself). Shown in the review page next to the form.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const apiUrl = process.env.INVOICEDESK_API_URL;
  if (!apiUrl) return new NextResponse('This needs the InvoiceDesk API.', { status: 404 });
  const here = `/bills/${encodeURIComponent(id)}/document`;
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const signIn = () => {
    const target = request.cookies.has(REFRESH_COOKIE) ? '/auth/refresh' : '/login';
    return NextResponse.redirect(new URL(`${target}?next=${encodeURIComponent(here)}`, request.url));
  };
  if (!token) return signIn();

  let res: Response;
  try {
    res = await fetch(`${apiUrl.replace(/\/+$/, '')}/bills/${encodeURIComponent(id)}/document`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return new NextResponse('The InvoiceDesk API could not be reached.', { status: 502 });
  }
  if (res.status === 401) return signIn();
  if (!res.ok)
    return new NextResponse(res.status === 404 ? 'Bill not found.' : 'The PDF could not be loaded.', {
      status: res.status,
    });
  return new NextResponse(res.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': res.headers.get('content-disposition') ?? 'inline; filename="bill.pdf"',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
