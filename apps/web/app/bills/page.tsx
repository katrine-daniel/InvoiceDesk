import { formatINR, type BillRecord, type BillStatus, type Page } from '@invoicedesk/shared';
import Link from 'next/link';
import { inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { queryString } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { apiUrl, callApi } from '../../lib/server';

export const dynamic = 'force-dynamic';

const TABS: { label: string; status?: BillStatus }[] = [
  { label: 'All' },
  { label: 'Needs review', status: 'needs_review' },
  { label: 'Saved', status: 'saved' },
];

export default async function BillsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; search?: string; page?: string; saved?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Bills" active="bills" />;
  const { status, search, page, saved } = await searchParams;
  const qs = queryString({ status, search, page });
  const result = await callApi<Page<BillRecord>>(`/bills${qs}`, `/bills${qs}`);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Purchase bills"
        active="bills"
        demo={false}
        actions={
          <Link href="/bills/upload" className={primaryButton}>
            Upload a bill
          </Link>
        }
      />
      {saved && <Notice>The bill was saved.</Notice>}

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <nav aria-label="Bill status" className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {TABS.map((tab) => {
            const current = (status || undefined) === tab.status;
            return (
              <Link
                key={tab.label}
                href={`/bills${queryString({ status: tab.status, search })}`}
                aria-current={current ? 'page' : undefined}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  current ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
        <form role="search" action="/bills" className="flex items-end gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <div className="min-w-56">
            <label htmlFor="search" className="block text-xs font-medium text-slate-600">
              Search vendor, GSTIN, bill number or file
            </label>
            <input id="search" name="search" type="search" defaultValue={search} className={inputClass} />
          </div>
          <button type="submit" className={secondaryButton}>
            Search
          </button>
        </form>
      </div>

      {!result.ok ? (
        <Notice tone="red">{result.message}</Notice>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  {['Vendor', 'Bill number', 'Bill date', 'GST', 'Total', 'Status'].map((h) => (
                    <th key={h} scope="col" className={`px-4 py-3 ${h === 'GST' || h === 'Total' ? 'text-right' : ''}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.data.data.map((b) => {
                  const gst = (b.cgst ?? 0) + (b.sgst ?? 0) + (b.igst ?? 0);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link href={`/bills/${b.id}`} className="font-medium text-indigo-700 hover:underline">
                          {b.vendorName ?? b.fileName}
                        </Link>
                        {b.vendorGstin && <span className="block text-xs text-slate-500">{b.vendorGstin}</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{b.billNumber ?? '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {b.billDate ? formatDate(b.billDate) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                        {gst > 0 ? formatINR(gst) : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                        {b.total !== null ? formatINR(b.total) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        {b.status === 'saved' ? (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                            Saved
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                            Needs review
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {result.data.data.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      {search || status ? (
                        'No bills match.'
                      ) : (
                        <>
                          No bills yet.{' '}
                          <Link href="/bills/upload" className="text-indigo-700 underline">
                            Upload your first vendor bill
                          </Link>
                          .
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            total={result.data.total}
            href={(p) => `/bills${queryString({ status, search, page: p > 1 ? p : undefined })}`}
          />
        </>
      )}
    </main>
  );
}
