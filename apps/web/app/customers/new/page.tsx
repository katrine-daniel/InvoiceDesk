import { CustomerForm } from '../../../components/CustomerForm';
import { AppHeader, NeedsApi } from '../../../components/ui';
import { apiUrl } from '../../../lib/server';

export const dynamic = 'force-dynamic';

const EMPTY = { name: '', email: '', phone: '', gstin: '', stateCode: '', address: '' };

export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Add customer" active="customers" />;
  const { returnTo } = await searchParams;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title="Add customer" active="customers" demo={false} />
      <CustomerForm initial={EMPTY} returnTo={returnTo === '/invoices/new' ? returnTo : undefined} />
    </main>
  );
}
