import {
  describeReminderStep,
  formatINR,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  type InvoicePayments,
  type ISODate,
  type ReminderRecord,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { deletePaymentAction, recordPaymentAction } from '../app/invoices/actions';
import { formatDate } from '../lib/format';
import { defaultPaymentValues } from '../lib/payments';
import { dangerButton, inputClass, primaryButton } from './styles';

/** Payment history with the balance after each payment, and the form to record the next one. */
export function PaymentsSection({
  invoiceId,
  issueDate,
  history,
  today,
}: {
  invoiceId: string;
  issueDate: ISODate;
  history: InvoicePayments;
  today: ISODate;
}) {
  const defaults = defaultPaymentValues(today, history.balanceDue);
  return (
    <section aria-labelledby="payments-heading" className="mt-8">
      <h2 id="payments-heading" className="mb-3 text-lg font-semibold">
        Payments
      </h2>
      {history.payments.length === 0 ? (
        <p className="mb-4 rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
          No payments recorded yet.
        </p>
      ) : (
        <div className="mb-4 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Date
                </th>
                <th scope="col" className="px-4 py-3">
                  Method
                </th>
                <th scope="col" className="px-4 py-3">
                  Reference
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Amount
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Balance after
                </th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">{formatDate(p.date)}</td>
                  <td className="px-4 py-3">
                    {PAYMENT_METHOD_LABELS[p.method]}
                    {p.recordedBy && <span className="block text-xs text-slate-500">by {p.recordedBy}</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {p.reference ?? '—'}
                    {p.notes && <span className="block text-xs text-slate-500">{p.notes}</span>}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(p.amount)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(p.balanceAfter)}</td>
                  <td className="px-4 py-3 text-right">
                    <form action={deletePaymentAction}>
                      <input type="hidden" name="id" value={invoiceId} />
                      <input type="hidden" name="paymentId" value={p.id} />
                      <button
                        type="submit"
                        className={dangerButton}
                        aria-label={`Remove payment of ${formatINR(p.amount)}`}
                      >
                        Remove
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {history.balanceDue > 0 && (
        <form
          action={recordPaymentAction}
          className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-6"
        >
          <input type="hidden" name="id" value={invoiceId} />
          <h3 className="text-sm font-semibold sm:col-span-6">
            Record a payment <span className="font-normal text-slate-500">· {formatINR(history.balanceDue)} due</span>
          </h3>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Date
            <input
              type="date"
              name="date"
              required
              min={issueDate}
              max={today}
              defaultValue={defaults.date}
              className={inputClass}
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Amount (₹)
            <input name="amount" required inputMode="decimal" defaultValue={defaults.amount} className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Method
            <select name="method" defaultValue={defaults.method} className={inputClass}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            Reference (optional)
            <input name="reference" maxLength={100} placeholder="UTR or cheque number" className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            Notes (optional)
            <input name="notes" maxLength={500} className={inputClass} />
          </label>
          <div className="sm:col-span-6">
            <button type="submit" className={primaryButton}>
              Record payment
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

const REMINDER_STATUS_LABELS: Record<ReminderRecord['status'], string> = {
  pending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
};

/** Reminder emails, newest first. */
export function RemindersTable({ reminders, showInvoice }: { reminders: ReminderRecord[]; showInvoice: boolean }) {
  if (reminders.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
        No reminders sent yet.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-3">
              Sent
            </th>
            {showInvoice && (
              <th scope="col" className="px-4 py-3">
                Invoice
              </th>
            )}
            <th scope="col" className="px-4 py-3">
              Reminder
            </th>
            <th scope="col" className="px-4 py-3">
              To
            </th>
            <th scope="col" className="px-4 py-3">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {reminders.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3 whitespace-nowrap">{formatDate((r.sentAt ?? r.createdAt).slice(0, 10))}</td>
              {showInvoice && (
                <td className="px-4 py-3">
                  <Link href={`/invoices/${r.invoiceId}`} className="text-indigo-700 hover:underline">
                    {r.invoiceNumber}
                  </Link>
                  <span className="block text-xs text-slate-500">{r.customerName}</span>
                </td>
              )}
              <td className="px-4 py-3">
                {describeReminderStep(r)}
                <span className="block text-xs text-slate-500">{r.subject}</span>
              </td>
              <td className="px-4 py-3 text-slate-600">{r.recipient}</td>
              <td className="px-4 py-3">
                <span className={r.status === 'failed' ? 'font-medium text-red-700' : ''}>
                  {REMINDER_STATUS_LABELS[r.status]}
                </span>
                {r.error && <span className="block text-xs text-red-700">{r.error}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
