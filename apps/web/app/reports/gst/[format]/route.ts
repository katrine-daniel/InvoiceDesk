import { todayIn } from '@invoicedesk/shared';
import { NextResponse, type NextRequest } from 'next/server';
import { parseReportForm } from '../../../../lib/reports';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../../../../lib/session';

const FORMATS = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const;

/**
 * GET /reports/gst/xlsx or /reports/gst/pdf — the GST report file, fetched from the API with the signed-in user's
 * token (the browser never holds the token itself) and sent as a download.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ format: string }> }) {
  const { format } = await params;
  if (!(format in FORMATS)) return new NextResponse('Unknown report format.', { status: 404 });
  const apiUrl = process.env.INVOICEDESK_API_URL;
  if (!apiUrl) return new NextResponse('This needs the InvoiceDesk API.', { status: 404 });
  const form = parseReportForm(Object.fromEntries(request.nextUrl.searchParams), todayIn('Asia/Kolkata', new Date()));
  if (!form.ok) return new NextResponse(form.message, { status: 400 });
  const here = `/reports${request.nextUrl.search}`;
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const signIn = () => {
    const target = request.cookies.has(REFRESH_COOKIE) ? '/auth/refresh' : '/login';
    return NextResponse.redirect(new URL(`${target}?next=${encodeURIComponent(here)}`, request.url));
  };
  if (!token) return signIn();

  let res: Response;
  try {
    res = await fetch(`${apiUrl.replace(/\/+$/, '')}/reports/gst/${format}${form.qs}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return new NextResponse('The InvoiceDesk API could not be reached.', { status: 502 });
  }
  if (res.status === 401) return signIn();
  if (!res.ok) return new NextResponse('The report could not be made.', { status: res.status });
  return new NextResponse(res.body, {
    headers: {
      'Content-Type': FORMATS[format as keyof typeof FORMATS],
      'Content-Disposition': res.headers.get('content-disposition') ?? `attachment; filename="gst-report.${format}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
