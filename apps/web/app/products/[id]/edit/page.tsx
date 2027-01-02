import type { Product } from '@invoicedesk/shared';
import { notFound } from 'next/navigation';
import { ProductForm } from '../../../../components/ProductForm';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { productToFormValues } from '../../../../lib/products';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Edit product" active="products" />;
  const { id } = await params;
  const result = await callApi<Product>(`/products/${id}/edit`, `/products/${encodeURIComponent(id)}`);
  if (!result.ok && result.status === 404) notFound();
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title={result.ok ? `Edit ${result.data.name}` : 'Edit product'} active="products" demo={false} />
      {result.ok ? (
        <ProductForm id={id} initial={productToFormValues(result.data)} />
      ) : (
        <Notice tone="red">{result.message}</Notice>
      )}
    </main>
  );
}
