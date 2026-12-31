import { todayIn } from '@invoicedesk/shared';
import { NextResponse, type NextRequest } from 'next/server';
import { proxyApiFile } from '../../../../../lib/download';
import { parseStatementForm } from '../../../../../lib/statement';

/** GET /customers/:id/statement/pdf — the customer's statement PDF from the API, sent as a download. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const form = parseStatementForm(
    Object.fromEntries(request.nextUrl.searchParams),
    todayIn('Asia/Kolkata', new Date()),
  );
  if (!form.ok) return new NextResponse(form.message, { status: 400 });
  const customer = encodeURIComponent(id);
  return proxyApiFile(request, {
    path: `/customers/${customer}/statement/pdf${form.qs}`,
    here: `/customers/${customer}/statement${form.qs}`,
    contentType: 'application/pdf',
    fallbackName: 'statement.pdf',
    failure: 'The statement could not be made.',
  });
}
