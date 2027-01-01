import {
  canDo,
  formatINR,
  todayIn,
  type InvoiceCreditNotes,
  type InvoiceDetail,
  type InvoicePayments,
  type Page,
  type ReminderRecord,
} from '@invoicedesk/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { CreditNotesSection } from '../../../components/CreditNotes';
import { PaymentsSection, RemindersTable } from '../../../components/Payments';
import { StatusBadge } from '../../../components/StatusBadge';
import { dangerButton, primaryButton, secondaryButton } from '../../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../../components/ui';
import { invoiceRates } from '../../../lib/credit-notes';
import { formatDate } from '../../../lib/format';
import { apiUrl, callApi } from '../../../lib/server';
import { invoiceAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Invoice" />;
  const { id } = await params;
  const { error, notice } = await searchParams;
  const result = await callApi<InvoiceDetail>(`/invoices/${id}`, `/invoices/${encodeURIComponent(id)}`);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <AppHeader title="Invoice" active="invoices" demo={false} />
        <Notice tone="red">{result.message}</Notice>
      </main>
    );
  }
  const inv = result.data;
  const here = `/invoices/${encodeURIComponent(id)}`;
  // Payments, credit notes and reminders only exist for invoices that were sent.
  const [payments, creditNotes, reminders] =
    inv.state === 'draft'
      ? [null, null, null]
      : await Promise.all([
          callApi<InvoicePayments>(here, `/invoices/${encodeURIComponent(id)}/payments`),
          callApi<InvoiceCreditNotes>(here, `/invoices/${encodeURIComponent(id)}/credit-notes`),
          callApi<Page<ReminderRecord>>(here, `/reminders?invoiceId=${encodeURIComponent(id)}&pageSize=50`),
        ]);
  const action = (name: 'send' | 'cancel' | 'delete', label: string, style: string) => (
    <form action={invoiceAction}>
      <input type="hidden" name="id" value={inv.id} />
      <input type="hidden" name="action" value={name} />
      <button type="submit" className={style}>
        {label}
      </button>
    </form>
  );

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title={`Invoice ${inv.number}`}
        active="invoices"
        demo={false}
        actions={
          <>
            {canDo('edit', inv.state) && (
              <Link href={`/invoices/${inv.id}/edit`} className={secondaryButton}>
                Edit
              </Link>
            )}
            {canDo('send', inv.state) && action('send', 'Mark as sent', primaryButton)}
            {canDo('cancel', inv.state) &&
              inv.amountPaid === 0 &&
              inv.credited === 0 &&
              action('cancel', 'Cancel invoice', dangerButton)}
            {canDo('delete', inv.state) && action('delete', 'Delete draft', dangerButton)}
          </>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {!error && notice && NOTICES[notice] && <Notice tone="green">{NOTICES[notice]}</Notice>}

      <section className="mb-6 grid gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-4">
        <Fact label="Status">
          <StatusBadge status={inv.status} daysOverdue={inv.daysOverdue} />
        </Fact>
        <Fact label="Customer">
          <span className="font-medium">{inv.customer.name}</span>
          {inv.customer.gstin && <span className="block text-xs text-slate-500">GSTIN {inv.customer.gstin}</span>}
          {inv.customer.address && <span className="block text-xs text-slate-500">{inv.customer.address}</span>}
        </Fact>
        <Fact label="Invoice date">{formatDate(inv.issueDate)}</Fact>
        <Fact label="Due date">{formatDate(inv.dueDate)}</Fact>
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
                Discount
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
            {inv.items.map((item) => (
              <tr key={item.position}>
                <td className="px-4 py-3 text-slate-500">{item.position}</td>
                <td className="px-4 py-3">{item.description}</td>
                <td className="px-4 py-3 text-right tabular-nums">{item.quantity}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(item.unitPrice)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{item.discount ? formatINR(item.discount) : '—'}</td>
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
          {inv.notes && (
            <>
              <h2 className="mb-1 font-semibold text-slate-800">Notes</h2>
              <p className="whitespace-pre-line">{inv.notes}</p>
            </>
          )}
        </div>
        <dl className="space-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <Amount label="Subtotal" value={inv.totals.subtotal} />
          {inv.totals.discount > 0 && <Amount label="Discount" value={-inv.totals.discount} />}
          <Amount label="Taxable value" value={inv.totals.taxable} />
          {inv.supplyType === 'intra_state' ? (
            <>
              <Amount label="CGST" value={inv.totals.cgst} />
              <Amount label="SGST" value={inv.totals.sgst} />
            </>
          ) : (
            <Amount label="IGST" value={inv.totals.igst} />
          )}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatINR(inv.totals.total)}</dd>
          </div>
          {inv.state === 'sent' && (
            <>
              {inv.credited > 0 && <Amount label="Credit notes" value={-inv.credited} />}
              <Amount label="Paid" value={inv.amountPaid} />
              <div className="flex justify-between font-semibold">
                <dt>Balance due</dt>
                <dd className="tabular-nums">{formatINR(inv.balanceDue)}</dd>
              </div>
            </>
          )}
        </dl>
      </section>

      {payments && !payments.ok && <Notice tone="red">Payments could not be loaded: {payments.message}</Notice>}
      {payments?.ok && (inv.state === 'sent' || payments.data.payments.length > 0) && (
        <PaymentsSection invoiceId={inv.id} issueDate={inv.issueDate} history={payments.data} today={todayIn()} />
      )}
      {creditNotes && !creditNotes.ok && (
        <Notice tone="red">Credit notes could not be loaded: {creditNotes.message}</Notice>
      )}
      {creditNotes?.ok && (inv.state === 'sent' || creditNotes.data.creditNotes.length > 0) && (
        <CreditNotesSection
          invoiceId={inv.id}
          issueDate={inv.issueDate}
          data={creditNotes.data}
          rates={invoiceRates(inv.items)}
          today={todayIn()}
        />
      )}
      {reminders?.ok && inv.state === 'sent' && (
        <section aria-labelledby="reminders-heading" className="mt-8">
          <h2 id="reminders-heading" className="mb-3 text-lg font-semibold">
            Reminders
          </h2>
          <RemindersTable reminders={reminders.data.data} showInvoice={false} />
        </section>
      )}

      <p className="mt-6 text-sm">
        <Link href="/" className="text-indigo-700 hover:underline">
          ← All invoices
        </Link>
      </p>
    </main>
  );
}

const NOTICES: Record<string, string> = {
  'payment-recorded': 'Payment recorded.',
  'payment-removed': 'Payment removed.',
  'credit-note-issued': 'Credit note issued. The balance due and the GST report now include it.',
};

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
      <dd className="tabular-nums">{value < 0 ? `− ${formatINR(-value)}` : formatINR(value)}</dd>
    </div>
  );
}
