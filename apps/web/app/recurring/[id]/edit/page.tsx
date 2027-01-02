import type { BusinessProfile, CustomerListItem, Page, RecurringInvoiceDetail } from '@invoicedesk/shared';
import { notFound } from 'next/navigation';
import { InvoiceForm } from '../../../../components/InvoiceForm';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { recurringToFormValues } from '../../../../lib/forms';
import { catalogue } from '../../../../lib/catalogue';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function EditRecurringPage({ params }: { params: Promise<{ id: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Edit recurring invoice" active="recurring" />;
  const { id } = await params;
  const here = `/recurring/${id}/edit`;
  const [recurring, customers, business, products] = await Promise.all([
    callApi<RecurringInvoiceDetail>(here, `/recurring-invoices/${encodeURIComponent(id)}`),
    callApi<Page<CustomerListItem>>(here, '/customers?pageSize=100'),
    callApi<BusinessProfile>(here, '/business'),
    catalogue(here),
  ]);
  if (!recurring.ok && recurring.status === 404) notFound();
  const failed = [recurring, customers, business].find((r) => !r.ok);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader
        title={recurring.ok ? `Edit schedule for ${recurring.data.customer.name}` : 'Edit recurring invoice'}
        active="recurring"
        demo={false}
      />
      {failed && !failed.ok ? (
        <Notice tone="red">{failed.message}</Notice>
      ) : (
        recurring.ok &&
        customers.ok &&
        business.ok && (
          <>
            {recurring.data.lastDate && (
              <Notice>
                Invoices already written stay as they are, and their dates are not written again. Changes apply to the
                next invoices.
              </Notice>
            )}
            <InvoiceForm
              kind="recurring"
              id={id}
              customers={
                customers.data.data.some((c) => c.id === recurring.data.customer.id)
                  ? customers.data.data
                  : [recurring.data.customer, ...customers.data.data]
              }
              businessStateCode={business.data.stateCode}
              products={products}
              initial={recurringToFormValues(recurring.data)}
            />
          </>
        )
      )}
    </main>
  );
}
