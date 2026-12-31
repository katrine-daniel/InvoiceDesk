import { todayIn } from '@invoicedesk/shared';
import { NextResponse, type NextRequest } from 'next/server';
import { proxyApiFile } from '../../../../lib/download';
import { parseReportForm } from '../../../../lib/reports';

const FORMATS = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const;

/** GET /reports/gst/xlsx or /reports/gst/pdf — the GST report file from the API, sent as a download. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ format: string }> }) {
  const { format } = await params;
  if (!(format in FORMATS)) return new NextResponse('Unknown report format.', { status: 404 });
  if (!process.env.INVOICEDESK_API_URL) return new NextResponse('This needs the InvoiceDesk API.', { status: 404 });
  const form = parseReportForm(Object.fromEntries(request.nextUrl.searchParams), todayIn('Asia/Kolkata', new Date()));
  if (!form.ok) return new NextResponse(form.message, { status: 400 });
  return proxyApiFile(request, {
    path: `/reports/gst/${format}${form.qs}`,
    here: `/reports${request.nextUrl.search}`,
    contentType: FORMATS[format as keyof typeof FORMATS],
    fallbackName: `gst-report.${format}`,
    failure: 'The report could not be made.',
  });
}
