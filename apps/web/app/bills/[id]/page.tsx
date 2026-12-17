import type { BillDetail } from '@invoicedesk/shared';
import { notFound } from 'next/navigation';
import { BillForm } from '../../../components/BillForm';
import { dangerButton } from '../../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../../components/ui';
import { billToFormValues } from '../../../lib/bills';
import { apiUrl, callApi } from '../../../lib/server';
import { deleteBillAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function BillPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Bill" active="bills" />;
  const { id } = await params;
  const { error } = await searchParams;
  const result = await callApi<BillDetail>(`/bills/${id}`, `/bills/${encodeURIComponent(id)}`);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <AppHeader title="Bill" active="bills" demo={false} />
        <Notice tone="red">{result.message}</Notice>
      </main>
    );
  }
  const bill = result.data;
  const saved = bill.status === 'saved';
  const documentUrl = `/bills/${encodeURIComponent(bill.id)}/document`;
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title={saved ? `Bill ${bill.billNumber ?? ''}`.trim() : 'Check the bill'}
        active="bills"
        demo={false}
        actions={
          <form action={deleteBillAction}>
            <input type="hidden" name="id" value={bill.id} />
            <button type="submit" className={dangerButton}>
              Delete bill
            </button>
          </form>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {!saved && (
        <Notice>
          These details were read from <strong>{bill.fileName}</strong>. Check every field against the PDF, correct
          anything that is wrong and save.
          {bill.extraction.warnings.length > 0 && (
            <span className="mt-2 block">
              {bill.extraction.warnings.map((w) => (
                <span key={w} className="block">
                  • {w}
                </span>
              ))}
            </span>
          )}
        </Notice>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <BillForm id={bill.id} initial={billToFormValues(bill)} missing={bill.extraction.missing} saved={saved} />
        <section aria-label="Uploaded PDF" className="space-y-2">
          <iframe
            src={documentUrl}
            title={`PDF of ${bill.fileName}`}
            className="hidden h-[720px] w-full rounded-lg border border-slate-200 bg-white lg:block"
          />
          <a href={documentUrl} target="_blank" rel="noopener" className="text-sm text-indigo-700 hover:underline">
            Open {bill.fileName} ({bill.pageCount} {bill.pageCount === 1 ? 'page' : 'pages'},{' '}
            {Math.max(1, Math.round(bill.fileSize / 1024))} KB)
          </a>
        </section>
      </div>
    </main>
  );
}
