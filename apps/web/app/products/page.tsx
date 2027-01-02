import {
  formatINR,
  PRODUCT_KIND_LABELS,
  PRODUCT_KINDS,
  type Page,
  type Product,
  type ProductKind,
} from '@invoicedesk/shared';
import Link from 'next/link';
import { dangerButton, inputClass, primaryButton, secondaryButton } from '../../components/styles';
import { AppHeader, NeedsApi, Notice, Pagination } from '../../components/ui';
import { queryString } from '../../lib/api';
import { apiUrl, callApi } from '../../lib/server';
import { deleteProductAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; kind?: string; page?: string; error?: string }>;
}) {
  if (!apiUrl()) return <NeedsApi title="Products and services" active="products" />;
  const { search, page, error, ...raw } = await searchParams;
  const kind = PRODUCT_KINDS.includes(raw.kind as ProductKind) ? (raw.kind as ProductKind) : undefined;
  const qs = queryString({ search, kind, page });
  const result = await callApi<Page<Product>>(`/products${qs}`, `/products${qs}`);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <AppHeader
        title="Products and services"
        active="products"
        demo={false}
        actions={
          <Link href="/products/new" className={primaryButton}>
            Add product
          </Link>
        }
      />
      {error && <Notice tone="red">{error}</Notice>}

      <form role="search" action="/products" className="mb-4 flex items-end gap-2">
        {kind && <input type="hidden" name="kind" value={kind} />}
        <div className="min-w-56 flex-1">
          <label htmlFor="search" className="block text-xs font-medium text-slate-600">
            Search name or HSN/SAC
          </label>
          <input id="search" name="search" type="search" defaultValue={search} className={inputClass} />
        </div>
        <button type="submit" className={secondaryButton}>
          Search
        </button>
      </form>

      <nav aria-label="Filter by kind" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...PRODUCT_KINDS].map((k) => (
          <Link
            key={k ?? 'all'}
            href={`/products${queryString({ search, kind: k })}`}
            aria-current={kind === k ? 'page' : undefined}
            className={`rounded-full px-3 py-1 text-sm ${
              kind === k ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
            }`}
          >
            {k ? PRODUCT_KIND_LABELS[k] : 'All'}
          </Link>
        ))}
      </nav>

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
                    Kind
                  </th>
                  <th scope="col" className="px-4 py-3">
                    HSN/SAC
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Price
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    GST
                  </th>
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.data.data.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">{p.name}</td>
                    <td className="px-4 py-3 text-slate-600">{PRODUCT_KIND_LABELS[p.kind]}</td>
                    <td className="px-4 py-3 text-slate-600 tabular-nums">{p.code ?? '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatINR(p.unitPrice)}
                      {p.unit && <span className="text-slate-500"> / {p.unit}</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{p.gstRate}%</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Link href={`/products/${p.id}/edit`} className={secondaryButton}>
                          Edit
                        </Link>
                        <form action={deleteProductAction}>
                          <input type="hidden" name="id" value={p.id} />
                          <button type="submit" className={dangerButton} aria-label={`Delete ${p.name}`}>
                            Delete
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
                {result.data.data.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      {search || kind
                        ? 'No products match this filter.'
                        : 'No products yet. Add what you sell to pick it on invoices.'}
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
            href={(n) => `/products${queryString({ search, kind, page: n > 1 ? n : undefined })}`}
          />
        </>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Prices are before GST. Changing or deleting a product does not change invoices already written.
      </p>
    </main>
  );
}
