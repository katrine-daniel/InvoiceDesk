import { formatINR, GST_SALES_STATUSES, todayIn, type GstReport, type TaxTotals } from '@invoicedesk/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice } from '../../components/ui';
import { formatDate, STATUS_LABELS } from '../../lib/format';
import { GST_STATUS_LABELS, parseReportForm } from '../../lib/reports';
import { apiUrl, callApi } from '../../lib/server';

export const dynamic = 'force-dynamic';

const HEADS = ['Taxable value', 'CGST', 'SGST', 'IGST', 'Total'] as const;
const cell = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';
const th = 'px-3 py-2 text-right font-medium';

function Amounts({ totals }: { totals: Partial<Pick<TaxTotals, 'taxable'>> & Omit<TaxTotals, 'taxable'> }) {
  return (
    <>
      <td className={cell}>{totals.taxable === undefined ? '' : formatINR(totals.taxable)}</td>
      <td className={cell}>{formatINR(totals.cgst)}</td>
      <td className={cell}>{formatINR(totals.sgst)}</td>
      <td className={cell}>{formatINR(totals.igst)}</td>
      <td className={cell}>{formatINR(totals.total)}</td>
    </>
  );
}

function Table({ caption, first, children }: { caption: string; first: string[]; children: ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-lg font-semibold">{caption}</h2>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              {first.map((h) => (
                <th key={h} scope="col" className="px-3 py-2 text-left font-medium">
                  {h}
                </th>
              ))}
              {HEADS.map((h) => (
                <th key={h} scope="col" className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">{children}</tbody>
        </table>
      </div>
    </section>
  );
}

function Empty({ columns, text }: { columns: number; text: string }) {
  return (
    <tr>
      <td colSpan={columns} className="px-3 py-4 text-center text-slate-500">
        {text}
      </td>
    </tr>
  );
}

function Report({ report }: { report: GstReport }) {
  return (
    <>
      <Table caption="Summary" first={['']}>
        <tr>
          <th scope="row" className="px-3 py-2 text-left font-normal">
            Output tax ({report.sales.count} invoice{report.sales.count === 1 ? '' : 's'})
          </th>
          <Amounts totals={report.sales} />
        </tr>
        <tr>
          <th scope="row" className="px-3 py-2 text-left font-normal">
            Less credit notes ({report.credits.count})
          </th>
          <Amounts totals={report.credits} />
        </tr>
        <tr>
          <th scope="row" className="px-3 py-2 text-left font-normal">
            Input tax ({report.purchases.count} bill{report.purchases.count === 1 ? '' : 's'})
          </th>
          <Amounts totals={report.purchases} />
        </tr>
        <tr className="bg-slate-50 font-semibold">
          <th scope="row" className="px-3 py-2 text-left">
            Net tax payable
          </th>
          <Amounts totals={report.netTax} />
        </tr>
      </Table>
      {report.netTax.total < 0 && (
        <Notice tone="green">Input tax is higher than output tax: the difference is credit carried forward.</Notice>
      )}

      <Table caption="Sales by GST rate" first={['Rate']}>
        {report.sales.byRate.length === 0 && <Empty columns={6} text="No sales in this period." />}
        {report.sales.byRate.map((r) => (
          <tr key={r.rate}>
            <td className="px-3 py-2">{r.rate}%</td>
            <Amounts totals={{ ...r, total: r.cgst + r.sgst + r.igst }} />
          </tr>
        ))}
      </Table>

      <Table caption="Sales (output tax)" first={['Invoice', 'Date', 'Customer', 'Status']}>
        {report.sales.invoices.length === 0 && <Empty columns={9} text="No sent invoices in this period." />}
        {report.sales.invoices.map((i) => (
          <tr key={i.id}>
            <td className="px-3 py-2 whitespace-nowrap">
              <Link href={`/invoices/${i.id}`} className="font-medium text-indigo-700 hover:underline">
                {i.number}
              </Link>
            </td>
            <td className="px-3 py-2 whitespace-nowrap">{formatDate(i.date)}</td>
            <td className="px-3 py-2">{i.customerName}</td>
            <td className="px-3 py-2 whitespace-nowrap">{STATUS_LABELS[i.status]}</td>
            <Amounts totals={i} />
          </tr>
        ))}
      </Table>

      <Table caption="Credit notes (output tax taken back)" first={['Credit note', 'Date', 'Invoice', 'Customer']}>
        {report.credits.notes.length === 0 && <Empty columns={9} text="No credit notes in this period." />}
        {report.credits.notes.map((n) => (
          <tr key={n.id}>
            <td className="px-3 py-2 whitespace-nowrap font-medium">{n.number}</td>
            <td className="px-3 py-2 whitespace-nowrap">{formatDate(n.date)}</td>
            <td className="px-3 py-2 whitespace-nowrap">
              <Link href={`/invoices/${n.invoiceId}`} className="font-medium text-indigo-700 hover:underline">
                {n.invoiceNumber}
              </Link>
            </td>
            <td className="px-3 py-2">{n.customerName}</td>
            <Amounts totals={n} />
          </tr>
        ))}
      </Table>

      <Table caption="Purchases (input tax)" first={['Bill', 'Date', 'Vendor', 'GSTIN']}>
        {report.purchases.bills.length === 0 && <Empty columns={9} text="No saved bills in this period." />}
        {report.purchases.bills.map((b) => (
          <tr key={b.id}>
            <td className="px-3 py-2 whitespace-nowrap">
              <Link href={`/bills/${b.id}`} className="font-medium text-indigo-700 hover:underline">
                {b.billNumber ?? 'No number'}
              </Link>
            </td>
            <td className="px-3 py-2 whitespace-nowrap">{formatDate(b.date)}</td>
            <td className="px-3 py-2">{b.vendorName ?? '—'}</td>
            <td className="px-3 py-2 font-mono text-xs">{b.vendorGstin ?? '—'}</td>
            <Amounts totals={b} />
          </tr>
        ))}
      </Table>
    </>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!apiUrl()) return <NeedsApi title="GST report" active="reports" />;
  const params = await searchParams;
  const form = parseReportForm(params, todayIn('Asia/Kolkata', new Date()));
  const result = form.ok ? await callApi<GstReport>(`/reports${form.qs}`, `/reports/gst${form.qs}`) : null;
  const values = form.ok ? form.query : form.values;
  const range = params.period === 'range';

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title="GST report"
        active="reports"
        demo={false}
        actions={
          form.ok && (
            <>
              <a href={`/reports/gst/xlsx${form.qs}`} className={secondaryButton} download>
                Download Excel
              </a>
              <a href={`/reports/gst/pdf${form.qs}`} className={secondaryButton} download>
                Download PDF
              </a>
            </>
          )
        }
      />

      <form
        method="get"
        className="mb-8 flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      >
        <fieldset className="flex flex-wrap items-end gap-4">
          <legend className="sr-only">Period</legend>
          <label className="text-sm">
            <span className="flex items-center gap-2 font-medium">
              <input type="radio" name="period" value="month" defaultChecked={!range} /> Month
            </span>
            <input type="month" name="month" defaultValue={values.month ?? ''} className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="flex items-center gap-2 font-medium">
              <input type="radio" name="period" value="range" defaultChecked={range} /> From
            </span>
            <input type="date" name="from" defaultValue={values.from ?? ''} className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="font-medium">To</span>
            <input type="date" name="to" defaultValue={values.to ?? ''} className={inputClass} />
          </label>
        </fieldset>
        <label className="text-sm">
          <span className="font-medium">Sales status</span>
          <select name="status" defaultValue={values.status ?? ''} className={inputClass}>
            <option value="">All sent invoices</option>
            {GST_SALES_STATUSES.map((s) => (
              <option key={s} value={s}>
                {GST_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={primaryButton}>
          Show report
        </button>
      </form>

      {!form.ok && <Notice tone="red">{form.message}</Notice>}
      {result && !result.ok && <Notice tone="red">{result.message}</Notice>}
      {result?.ok && (
        <>
          <p className="mb-6 text-sm text-slate-600">
            {formatDate(result.data.from)} to {formatDate(result.data.to)}. Output tax comes from sent invoices, input
            tax from saved bills; drafts, cancelled invoices and bills waiting for review are left out.
          </p>
          <Report report={result.data} />
        </>
      )}
    </main>
  );
}
