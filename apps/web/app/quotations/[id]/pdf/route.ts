import { NextResponse, type NextRequest } from 'next/server';
import { proxyApiFile } from '../../../../lib/download';

/** GET /quotations/:id/pdf — the quotation PDF from the API, sent as a download. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!process.env.INVOICEDESK_API_URL) return new NextResponse('This needs the InvoiceDesk API.', { status: 404 });
  const safe = encodeURIComponent(id);
  return proxyApiFile(request, {
    path: `/quotations/${safe}/pdf`,
    here: `/quotations/${safe}`,
    contentType: 'application/pdf',
    fallbackName: 'quotation.pdf',
    failure: 'The quotation PDF could not be made.',
  });
}
