import {
  formatINR,
  RECURRING_FREQUENCY_LABELS,
  recurringActionProblem,
  type RecurringAction,
  type RecurringInvoiceDetail,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { RecurringStatusBadge } from '../../../components/Recurring';
import { dangerButton, primaryButton, secondaryButton } from '../../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../../components/ui';
import { formatDate, STATUS_LABELS } from '../../../lib/format';
import { apiUrl, callApi } from '../../../lib/server';
import { recurringAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function RecurringInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; generated?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Recurring invoice" active="recurring" />;
  const { id } = await params;
  const { error, generated } = await searchParams;
  const here = `/recurring/${encodeURIComponent(id)}`;
  const result = await callApi<RecurringInvoiceDetail>(here, `/recurring-invoices/${encodeURIComponent(id)}`);
  if (!result.ok && result.status === 404) notFound();
  if (!result.ok) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <AppHeader title="Recurring invoice" active="recurring" demo={false} />
        <Notice tone="red">{result.message}</Notice>
      </main>
    );
  }
  const r = result.data;
  const paused = r.status === 'paused';
  const button = (name: RecurringAction | 'delete', label: string, style: string) =>
    (name === 'delete' || recurringActionProblem({ paused, nextDate: r.nextDate }, name) === null) && (
      <form action={recurringAction}>
        <input type="hidden" name="id" value={r.id} />
        <input type="hidden" name="action" value={name} />
        <button type="submit" className={style}>
          {label}
        </button>
      </form>
    );
  const written = generated !== undefined ? Number(generated) : undefined;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title={`Recurring invoice for ${r.customer.name}`}
        active="recurring"
        demo={false}
        actions={
          <>
            <Link href={`/recurring/${r.id}/edit`} className={secondaryButton}>
              Edit
            </Link>
            {button('generate', 'Write due drafts', primaryButton)}
            {button('pause', 'Pause', secondaryButton)}
            {button('resume', 'Resume', primaryButton)}
            {button('delete', 'Delete schedule', dangerButton)}
          </>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}
      {written !== undefined && Number.isInteger(written) && (
        <Notice tone="green">
          {written === 0
            ? 'Nothing was due yet.'
            : `${written} draft invoice${written === 1 ? '' : 's'} written; they are listed below.`}
        </Notice>
      )}
      {paused && <Notice>Paused: no invoices are written. Resuming starts from today and skips missed dates.</Notice>}
      {r.status === 'finished' && (
        <Notice>This schedule has ended. Change or remove its last date to run it again.</Notice>
      )}

      <section className="mb-6 grid gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-4">
        <Fact label="Status">
          <RecurringStatusBadge status={r.status} />
        </Fact>
        <Fact label="Customer">
          <span className="font-medium">{r.customer.name}</span>
          {r.customer.gstin && <span className="block text-xs text-slate-500">GSTIN {r.customer.gstin}</span>}
        </Fact>
        <Fact label="Repeats">
          {RECURRING_FREQUENCY_LABELS[r.frequency]} from {formatDate(r.startDate)}
          {r.endDate && <span className="block text-xs text-slate-500">until {formatDate(r.endDate)}</span>}
        </Fact>
        <Fact label="Days to pay">{r.dueInDays}</Fact>
      </section>

      <div className="mb-6 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <caption className="sr-only">Items on each invoice</caption>
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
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
                GST
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {r.items.map((item) => (
              <tr key={item.position}>
                <td className="px-4 py-3">
                  {item.description}
                  {item.discount > 0 && (
                    <span className="block text-xs text-slate-500">Discount {formatINR(item.discount)}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{item.quantity}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(item.unitPrice)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{item.gstRate}%</td>
                <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(item.totals.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="px-4 py-3" colSpan={4}>
                Each invoice, with GST
              </td>
              <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.totals.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <section className="grid gap-6 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <h2 className="mb-2 font-semibold text-slate-800">Coming invoices</h2>
          {r.upcoming.length === 0 ? (
            <p className="text-slate-500">None while {paused ? 'paused' : 'ended'}.</p>
          ) : (
            <ul className="space-y-1 text-slate-600">
              {r.upcoming.map((u) => (
                <li key={u.issueDate}>
                  {formatDate(u.issueDate)} <span className="text-slate-400">· due {formatDate(u.dueDate)}</span>
                </li>
              ))}
            </ul>
          )}
          {r.notes && (
            <>
              <h2 className="mt-4 mb-1 font-semibold text-slate-800">Notes on each invoice</h2>
              <p className="whitespace-pre-line text-slate-600">{r.notes}</p>
            </>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <h2 className="mb-2 font-semibold text-slate-800">Invoices written</h2>
          {r.invoices.length === 0 ? (
            <p className="text-slate-500">None yet.</p>
          ) : (
            <ul className="space-y-1">
              {r.invoices.map((invoice) => (
                <li key={invoice.id} className="flex justify-between gap-2">
                  <Link href={`/invoices/${invoice.id}`} className="font-medium text-indigo-700 hover:underline">
                    {invoice.number}
                  </Link>
                  <span className="text-slate-500">
                    {formatDate(invoice.issueDate)} · {STATE_LABELS[invoice.state]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="mt-6 text-sm">
        <Link href="/recurring" className="text-indigo-700 hover:underline">
          ← All recurring invoices
        </Link>
      </p>
    </main>
  );
}

const STATE_LABELS = { draft: STATUS_LABELS.draft, sent: 'Sent', cancelled: STATUS_LABELS.cancelled } as const;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-1 text-sm">{children}</div>
    </div>
  );
}
