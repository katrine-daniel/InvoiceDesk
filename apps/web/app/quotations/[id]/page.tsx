import {
  formatINR,
  quotationActionProblem,
  todayIn,
  type QuotationAction,
  type QuotationDetail,
} from '@invoicedesk/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { QuotationStatusBadge } from '../../../components/Quotations';
import { dangerButton, primaryButton, secondaryButton } from '../../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../../components/ui';
import { formatDate } from '../../../lib/format';
import { apiUrl, callApi } from '../../../lib/server';
import { quotationAction } from '../actions';

export const dynamic = 'force-dynamic';

/** The buttons a quotation offers: the actions the shared rules allow today (expired ones can only be declined). */
function offered(quotation: QuotationDetail, action: QuotationAction): boolean {
  return quotationActionProblem(quotation, action, todayIn()) === null;
}

export default async function QuotationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Quotation" active="quotations" />;
  const { id } = await params;
  const { error } = await searchParams;
  const here = `/quotations/${encodeURIComponent(id)}`;
  const result = await callApi<QuotationDetail>(here, here);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <AppHeader title="Quotation" active="quotations" demo={false} />
        <Notice tone="red">{result.message}</Notice>
      </main>
    );
  }
  const q = result.data;
  const button = (name: QuotationAction, label: string, style: string) =>
    offered(q, name) && (
      <form action={quotationAction}>
        <input type="hidden" name="id" value={q.id} />
        <input type="hidden" name="action" value={name} />
        <button type="submit" className={style}>
          {label}
        </button>
      </form>
    );

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title={`Quotation ${q.number}`}
        active="quotations"
        demo={false}
        actions={
          <>
            {offered(q, 'edit') && (
              <Link href={`/quotations/${q.id}/edit`} className={secondaryButton}>
                Edit
              </Link>
            )}
            <a href={`/quotations/${q.id}/pdf`} className={secondaryButton}>
              Download PDF
            </a>
            {button('send', 'Mark as sent', primaryButton)}
            {button('accept', 'Mark as accepted', secondaryButton)}
            {button('decline', 'Mark as declined', dangerButton)}
            {button('convert', 'Convert to invoice', primaryButton)}
            {button('delete', 'Delete draft', dangerButton)}
          </>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {q.status === 'expired' && (
        <Notice>
          This quotation expired on {formatDate(q.validUntil)}. It can still be declined; for new terms, write a new
          quotation.
        </Notice>
      )}
      {q.invoiceId && (
        <Notice tone="green">
          Converted into invoice{' '}
          <Link href={`/invoices/${q.invoiceId}`} className="font-medium underline">
            {q.invoiceNumber ?? 'draft'}
          </Link>
          .
        </Notice>
      )}

      <section className="mb-6 grid gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-4">
        <Fact label="Status">
          <QuotationStatusBadge status={q.status} />
        </Fact>
        <Fact label="Customer">
          <span className="font-medium">{q.customer.name}</span>
          {q.customer.gstin && <span className="block text-xs text-slate-500">GSTIN {q.customer.gstin}</span>}
        </Fact>
        <Fact label="Date">{formatDate(q.issueDate)}</Fact>
        <Fact label="Valid until">{formatDate(q.validUntil)}</Fact>
      </section>

      <div className="mb-6 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3">
                #
              </th>
              <th scope="col" className="px-4 py-3">
                Item
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Qty
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Unit price
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Taxable
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                GST
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {q.items.map((item) => (
              <tr key={item.position}>
                <td className="px-4 py-3 text-slate-500">{item.position}</td>
                <td className="px-4 py-3">
                  {item.description}
                  {item.discount > 0 && (
                    <span className="block text-xs text-slate-500">Discount {formatINR(item.discount)}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{item.quantity}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(item.unitPrice)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(item.totals.taxable)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{item.gstRate}%</td>
                <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(item.totals.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="grid gap-6 sm:grid-cols-2">
        <div className="text-sm text-slate-600">
          {q.notes && (
            <>
              <h2 className="mb-1 font-semibold text-slate-800">Notes</h2>
              <p className="whitespace-pre-line">{q.notes}</p>
            </>
          )}
        </div>
        <dl className="space-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <Amount label="Taxable value" value={q.totals.taxable} />
          {q.supplyType === 'intra_state' ? (
            <>
              <Amount label="CGST" value={q.totals.cgst} />
              <Amount label="SGST" value={q.totals.sgst} />
            </>
          ) : (
            <Amount label="IGST" value={q.totals.igst} />
          )}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatINR(q.totals.total)}</dd>
          </div>
        </dl>
      </section>

      <p className="mt-6 text-sm">
        <Link href="/quotations" className="text-indigo-700 hover:underline">
          ← All quotations
        </Link>
      </p>
    </main>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-1 text-sm">{children}</div>
    </div>
  );
}

function Amount({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-slate-600">
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatINR(value)}</dd>
    </div>
  );
}
