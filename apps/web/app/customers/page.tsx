import type { CustomerListItem, Page } from '@invoicedesk/shared';
import Link from 'next/link';
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { queryString } from '../../lib/api';
import { apiUrl, callApi } from '../../lib/server';
import { deleteCustomerAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; page?: string; error?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Customers" active="customers" />;
  const { search, page, error } = await searchParams;
  const qs = queryString({ search, page });
  const result = await callApi<Page<CustomerListItem>>(`/customers${qs}`, `/customers${qs}`);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Customers"
        active="customers"
        demo={false}
        actions={
          <Link href="/customers/new" className={primaryButton}>
            Add customer
          </Link>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}

      <form role="search" action="/customers" className="mb-4 flex items-end gap-2">
        <div className="min-w-56 flex-1">
          <label htmlFor="search" className="block text-xs font-medium text-slate-600">
            Search name, email, phone or GSTIN
          </label>
          <input id="search" name="search" type="search" defaultValue={search} className={inputClass} />
        </div>
        <button type="submit" className={secondaryButton}>
          Search
        </button>
      </form>

      {!result.ok ? (
        <Notice tone="red">{result.message}</Notice>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Name
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Contact
                  </th>
                  <th scope="col" className="px-4 py-3">
                    GSTIN
                  </th>
                  <th scope="col" className="px-4 py-3">
                    State
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Invoices
                  </th>
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.data.data.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{c.name}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {[c.email, c.phone].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{c.gstin ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{c.stateCode}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.invoiceCount > 0 ? (
                        <Link href={`/?customerId=${c.id}`} className="text-indigo-700 hover:underline">
                          {c.invoiceCount}
                        </Link>
                      ) : (
                        0
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Link href={`/customers/${c.id}/statement`} className={secondaryButton}>
                          Statement
                        </Link>
                        <Link href={`/customers/${c.id}/edit`} className={secondaryButton}>
                          Edit
                        </Link>
                        {c.invoiceCount === 0 && (
                          <form action={deleteCustomerAction}>
                            <input type="hidden" name="id" value={c.id} />
                            <button type="submit" className={dangerButton}>
                              Delete
                            </button>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {result.data.data.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      {search ? 'No customers match this search.' : 'No customers yet. Add your first customer.'}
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
            href={(p) => `/customers${queryString({ search, page: p > 1 ? p : undefined })}`}
          />
        </>
      )}
    </main>
  );
}
