import type { CustomerRecord } from '@invoicedesk/shared';
import { notFound } from 'next/navigation';
import { CustomerForm } from '../../../../components/CustomerForm';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { customerToFormValues } from '../../../../lib/forms';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Edit customer" active="customers" />;
  const { id } = await params;
  const result = await callApi<CustomerRecord>(`/customers/${id}/edit`, `/customers/${encodeURIComponent(id)}`);
  if (!result.ok && result.status === 404) notFound();
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title={result.ok ? `Edit ${result.data.name}` : 'Edit customer'} active="customers" demo={false} />
      {result.ok ? (
        <CustomerForm id={id} initial={customerToFormValues(result.data)} />
      ) : (
        <Notice tone="red">{result.message}</Notice>
      )}
    </main>
  );
}
