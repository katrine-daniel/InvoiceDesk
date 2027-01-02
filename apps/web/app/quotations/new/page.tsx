import { addDays, todayIn, type BusinessProfile, type CustomerListItem, type Page } from '@invoicedesk/shared';
import Link from 'next/link';
import { InvoiceForm } from '../../../components/InvoiceForm';
import { AppHeader, NeedsApi, Notice } from '../../../components/ui';
import { EMPTY_ITEM } from '../../../lib/forms';
import { catalogue } from '../../../lib/catalogue';
import { apiUrl, callApi } from '../../../lib/server';

export const dynamic = 'force-dynamic';

/** A new quotation is valid for 30 days unless changed. */
const VALID_DAYS = 30;

export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  if (!apiUrl()) return <NeedsApi title="New quotation" active="quotations" />;
  const { customerId = '' } = await searchParams;
  const here = '/quotations/new';
  const [customers, business, products] = await Promise.all([
    callApi<Page<CustomerListItem>>(here, '/customers?pageSize=100'),
    callApi<BusinessProfile>(here, '/business'),
    catalogue(here),
  ]);
  const today = todayIn();
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader title="New quotation" active="quotations" demo={false} />
      {!customers.ok || !business.ok ? (
        <Notice tone="red">{(!customers.ok && customers.message) || (!business.ok && business.message)}</Notice>
      ) : customers.data.total === 0 ? (
        <Notice>
          Add a customer first.{' '}
          <Link href="/customers/new?returnTo=/quotations/new" className="font-medium underline">
            Add customer
          </Link>
        </Notice>
      ) : (
        <InvoiceForm
          kind="quotation"
          customers={customers.data.data}
          businessStateCode={business.data.stateCode}
          products={products}
          initial={{
            customerId,
            issueDate: today,
            dueDate: addDays(today, VALID_DAYS),
            notes: '',
            items: [EMPTY_ITEM],
          }}
        />
      )}
    </main>
  );
}
