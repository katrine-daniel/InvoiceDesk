import type { BusinessProfile, CustomerListItem, Page, QuotationDetail } from '@invoicedesk/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InvoiceForm } from '../../../../components/InvoiceForm';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { quotationToFormValues } from '../../../../lib/forms';
import { catalogue } from '../../../../lib/catalogue';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Edit quotation" active="quotations" />;
  const { id } = await params;
  const here = `/quotations/${id}/edit`;
  const [quotation, customers, business, products] = await Promise.all([
    callApi<QuotationDetail>(here, `/quotations/${encodeURIComponent(id)}`),
    callApi<Page<CustomerListItem>>(here, '/customers?pageSize=100'),
    callApi<BusinessProfile>(here, '/business'),
    catalogue(here),
  ]);
  if (!quotation.ok && quotation.status === 404) notFound();
  const failed = [quotation, customers, business].find((r) => !r.ok);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title={quotation.ok ? `Edit ${quotation.data.number}` : 'Edit quotation'}
        active="quotations"
        demo={false}
      />
      {failed && !failed.ok ? (
        <Notice tone="red">{failed.message}</Notice>
      ) : quotation.ok && customers.ok && business.ok && quotation.data.state !== 'draft' ? (
        <Notice>
          Only drafts can be edited; this quotation is {quotation.data.state}.{' '}
          <Link href={`/quotations/${id}`} className="font-medium underline">
            Back to the quotation
          </Link>
        </Notice>
      ) : (
        quotation.ok &&
        customers.ok &&
        business.ok && (
          <InvoiceForm
            kind="quotation"
            id={id}
            customers={
              customers.data.data.some((c) => c.id === quotation.data.customer.id)
                ? customers.data.data
                : [quotation.data.customer, ...customers.data.data]
            }
            businessStateCode={business.data.stateCode}
            products={products}
            initial={quotationToFormValues(quotation.data)}
          />
        )
      )}
    </main>
  );
}
