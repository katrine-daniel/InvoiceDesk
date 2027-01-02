import { todayIn, type BusinessProfile, type CustomerListItem, type Page } from '@invoicedesk/shared';
import Link from 'next/link';
import { InvoiceForm } from '../../../components/InvoiceForm';
import { AppHeader, NeedsApi, Notice } from '../../../components/ui';
import { EMPTY_ITEM } from '../../../lib/forms';
import { catalogue } from '../../../lib/catalogue';
import { apiUrl, callApi } from '../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function NewRecurringPage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  if (!apiUrl()) return <NeedsApi title="New recurring invoice" active="recurring" />;
  const { customerId = '' } = await searchParams;
  const here = '/recurring/new';
  const [customers, business, products] = await Promise.all([
    callApi<Page<CustomerListItem>>(here, '/customers?pageSize=100'),
    callApi<BusinessProfile>(here, '/business'),
    catalogue(here),
  ]);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader title="New recurring invoice" active="recurring" demo={false} />
      {!customers.ok || !business.ok ? (
        <Notice tone="red">{(!customers.ok && customers.message) || (!business.ok && business.message)}</Notice>
      ) : customers.data.total === 0 ? (
        <Notice>
          Add a customer first.{' '}
          <Link href="/customers/new?returnTo=/recurring/new" className="font-medium underline">
            Add customer
          </Link>
        </Notice>
      ) : (
        <InvoiceForm
          kind="recurring"
          customers={customers.data.data}
          businessStateCode={business.data.stateCode}
          products={products}
          initial={{
            customerId,
            issueDate: '',
            dueDate: '',
            notes: '',
            items: [EMPTY_ITEM],
            schedule: { frequency: 'monthly', startDate: todayIn(), endDate: '', dueInDays: '15' },
          }}
        />
      )}
    </main>
  );
}
