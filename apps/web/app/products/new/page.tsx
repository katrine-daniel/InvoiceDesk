import { ProductForm } from '../../../components/ProductForm';
import { AppHeader, NeedsApi } from '../../../components/ui';
import { EMPTY_PRODUCT } from '../../../lib/products';
import { apiUrl } from '../../../lib/server';

export const dynamic = 'force-dynamic';

export default function NewProductPage() {
  if (!apiUrl()) return <NeedsApi title="Add product" active="products" />;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title="Add product or service" active="products" demo={false} />
      <ProductForm initial={EMPTY_PRODUCT} />
    </main>
  );
}
