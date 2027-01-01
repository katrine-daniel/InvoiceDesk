import { formatINR, todayIn, type CustomerStatement } from '@invoicedesk/shared';
import Link from 'next/link';
import { inputClass, primaryButton, secondaryButton } from '../../../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { formatDate } from '../../../../lib/format';
import { balanceText, parseStatementForm } from '../../../../lib/statement';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

const amount = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';

function Card({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

function Ledger({ statement }: { statement: CustomerStatement }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="min-w-full text-sm">
        <caption className="sr-only">
          Invoices and payments from {formatDate(statement.from)} to {formatDate(statement.to)}
        </caption>
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Date
            </th>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Details
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Invoiced
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Paid / credited
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Balance
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          <tr className="bg-slate-50/50">
            <td className="px-3 py-2 whitespace-nowrap">{formatDate(statement.from)}</td>
            <td className="px-3 py-2 font-medium">Opening balance</td>
            <td className={amount} />
            <td className={amount} />
            <td className={amount}>{balanceText(statement.openingBalance)}</td>
          </tr>
          {statement.entries.map((e, i) => (
            <tr key={`${e.kind}-${e.invoiceId}-${i}`}>
              <td className="px-3 py-2 whitespace-nowrap">{formatDate(e.date)}</td>
              <td className="px-3 py-2">
                {e.kind === 'invoice' ? 'Invoice ' : e.kind === 'payment' ? 'Payment for ' : ''}
                {e.kind === 'credit_note' && `Credit note ${e.creditNoteNumber ?? ''} on `}
                <Link href={`/invoices/${e.invoiceId}`} className="font-medium text-indigo-700 hover:underline">
                  {e.invoiceNumber}
                </Link>
              </td>
              <td className={amount}>{e.debit ? formatINR(e.debit) : ''}</td>
              <td className={amount}>{e.credit ? formatINR(e.credit) : ''}</td>
              <td className={amount}>{balanceText(e.balance)}</td>
            </tr>
          ))}
          {statement.entries.length === 0 && (
            <tr>
              <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                No invoices sent, credit notes issued or payments received in this period.
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
            <td className="px-3 py-2 whitespace-nowrap">{formatDate(statement.to)}</td>
            <td className="px-3 py-2">Closing balance</td>
            <td className={amount}>{formatINR(statement.totalInvoiced)}</td>
            <td className={amount}>{formatINR(statement.totalCredited + statement.totalReceived)}</td>
            <td className={amount}>{balanceText(statement.closingBalance)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default async function StatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!apiUrl()) return <NeedsApi title="Customer statement" active="customers" />;
  const { id } = await params;
  const customer = encodeURIComponent(id);
  const form = parseStatementForm(await searchParams, todayIn('Asia/Kolkata', new Date()));
  const result = form.ok
    ? await callApi<CustomerStatement>(
        `/customers/${customer}/statement${form.qs}`,
        `/customers/${customer}/statement${form.qs}`,
      )
    : null;
  const values = form.ok ? form : form.values;
  const statement = result?.ok ? result.data : null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title={statement ? `Statement: ${statement.customer.name}` : 'Customer statement'}
        active="customers"
        demo={false}
        actions={
          form.ok &&
          statement && (
            <a href={`/customers/${customer}/statement/pdf${form.qs}`} className={secondaryButton} download>
              Download PDF
            </a>
          )
        }
      />
      <p className="mb-4 text-sm">
        <Link href="/customers" className="text-indigo-700 hover:underline">
          ← All customers
        </Link>
      </p>

      <form
        method="get"
        className="mb-8 flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      >
        <label className="text-sm">
          <span className="font-medium">From</span>
          <input type="date" name="from" defaultValue={values.from ?? ''} className={inputClass} />
        </label>
        <label className="text-sm">
          <span className="font-medium">To</span>
          <input type="date" name="to" defaultValue={values.to ?? ''} className={inputClass} />
        </label>
        <button type="submit" className={primaryButton}>
          Show statement
        </button>
      </form>

      {!form.ok && <Notice tone="red">{form.message}</Notice>}
      {result && !result.ok && <Notice tone="red">{result.message}</Notice>}
      {statement && (
        <>
          <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card label={`Opening on ${formatDate(statement.from)}`} value={balanceText(statement.openingBalance)} />
            <Card label="Invoiced" value={formatINR(statement.totalInvoiced)} />
            <Card label="Credit notes" value={formatINR(statement.totalCredited)} />
            <Card label="Received" value={formatINR(statement.totalReceived)} />
            <Card label={`Closing on ${formatDate(statement.to)}`} value={balanceText(statement.closingBalance)} />
          </div>
          <Ledger statement={statement} />
          <p className="mt-4 text-sm text-slate-600">
            Only sent invoices count; drafts and cancelled invoices are left out.
          </p>
        </>
      )}
    </main>
  );
}
