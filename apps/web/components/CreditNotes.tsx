import { formatINR, type GstRate, type InvoiceCreditNotes, type ISODate } from '@invoicedesk/shared';
import { issueCreditNoteAction } from '../app/invoices/actions';
import { formatDate } from '../lib/format';
import { defaultCreditNoteValues } from '../lib/credit-notes';
import { inputClass, primaryButton } from './styles';

/** Credit notes issued against the invoice, and the form to issue the next one while money is still owed. */
export function CreditNotesSection({
  invoiceId,
  issueDate,
  data,
  rates,
  today,
}: {
  invoiceId: string;
  issueDate: ISODate;
  data: InvoiceCreditNotes;
  /** The GST rates on the invoice: a credit note may only use these. */
  rates: readonly GstRate[];
  today: ISODate;
}) {
  const defaults = defaultCreditNoteValues(today, rates);
  return (
    <section aria-labelledby="credit-notes-heading" className="mt-8">
      <h2 id="credit-notes-heading" className="mb-3 text-lg font-semibold">
        Credit notes
      </h2>
      {data.creditNotes.length === 0 ? (
        <p className="mb-4 rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
          No credit notes issued.
        </p>
      ) : (
        <div className="mb-4 overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Number
                </th>
                <th scope="col" className="px-4 py-3">
                  Date
                </th>
                <th scope="col" className="px-4 py-3">
                  Reason
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Taxable
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  GST
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.creditNotes.map((note) => (
                <tr key={note.id}>
                  <td className="px-4 py-3 font-medium whitespace-nowrap">{note.number}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDate(note.date)}</td>
                  <td className="px-4 py-3">
                    {note.reason}
                    {note.items.map((item, i) => (
                      <span key={i} className="block text-xs text-slate-500">
                        {item.description} · {formatINR(item.amount)} at {item.gstRate}%
                      </span>
                    ))}
                    {note.createdBy && <span className="block text-xs text-slate-500">by {note.createdBy}</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(note.totals.taxable)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatINR(note.totals.cgst + note.totals.sgst + note.totals.igst)}
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatINR(note.totals.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.balanceDue > 0 && rates.length > 0 && (
        <form
          action={issueCreditNoteAction}
          className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-6"
        >
          <input type="hidden" name="id" value={invoiceId} />
          <h3 className="text-sm font-semibold sm:col-span-6">
            Issue a credit note{' '}
            <span className="font-normal text-slate-500">· up to {formatINR(data.balanceDue)} with GST</span>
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
            Amount before GST (₹)
            <input name="amount" required inputMode="decimal" className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            GST rate
            <select name="gstRate" defaultValue={defaults.gstRate} className={inputClass}>
              {rates.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}%
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            Reason
            <input name="reason" required maxLength={300} placeholder="Goods returned" className={inputClass} />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-3">
            What is credited (optional)
            <input name="description" maxLength={200} placeholder="2 chairs" className={inputClass} />
          </label>
          <div className="sm:col-span-6">
            <button type="submit" className={primaryButton}>
              Issue credit note
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
