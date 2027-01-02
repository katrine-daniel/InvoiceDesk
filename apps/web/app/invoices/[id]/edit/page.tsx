import type { BusinessProfile, CustomerListItem, InvoiceDetail, Page } from '@invoicedesk/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InvoiceForm } from '../../../../components/InvoiceForm';
import { AppHeader, NeedsApi, Notice } from '../../../../components/ui';
import { invoiceToFormValues } from '../../../../lib/forms';
import { catalogue } from '../../../../lib/catalogue';
import { apiUrl, callApi } from '../../../../lib/server';

export const dynamic = 'force-dynamic';

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  if (!apiUrl()) return <NeedsApi title="Edit invoice" />;
  const { id } = await params;
  const here = `/invoices/${id}/edit`;
  const [invoice, customers, business, products] = await Promise.all([
    callApi<InvoiceDetail>(here, `/invoices/${encodeURIComponent(id)}`),
    callApi<Page<CustomerListItem>>(here, '/customers?pageSize=100'),
    callApi<BusinessProfile>(here, '/business'),
    catalogue(here),
  ]);
  if (!invoice.ok && invoice.status === 404) notFound();
  const failed = [invoice, customers, business].find((r) => !r.ok);
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <AppHeader title={invoice.ok ? `Edit ${invoice.data.number}` : 'Edit invoice'} active="invoices" demo={false} />
      {failed && !failed.ok ? (
        <Notice tone="red">{failed.message}</Notice>
      ) : invoice.ok && customers.ok && business.ok && invoice.data.state !== 'draft' ? (
        <Notice>
          Only drafts can be edited; this invoice is {invoice.data.state}.{' '}
          <Link href={`/invoices/${id}`} className="font-medium underline">
            Back to the invoice
          </Link>
        </Notice>
      ) : (
        invoice.ok &&
        customers.ok &&
        business.ok && (
          <InvoiceForm
            id={id}
            customers={withCurrent(customers.data.data, invoice.data)}
            businessStateCode={business.data.stateCode}
            products={products}
            initial={invoiceToFormValues(invoice.data)}
          />
        )
      )}
    </main>
  );
}

/** The invoice's own customer is always in the list, even beyond the first page of customers. */
function withCurrent(customers: CustomerListItem[], invoice: InvoiceDetail) {
  return customers.some((c) => c.id === invoice.customer.id) ? customers : [invoice.customer, ...customers];
}
