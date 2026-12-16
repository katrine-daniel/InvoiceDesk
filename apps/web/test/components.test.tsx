import { invoiceView, type Invoice } from '@invoicedesk/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The header's sign-out form imports a server action; the table and pager do not need it.
vi.mock('../app/actions', () => ({ logoutAction: async () => {} }));

const { InvoiceTable, Pagination } = await import('../components/ui');

const invoice: Invoice = {
  id: 'inv_1',
  number: 'INV-0001',
  customerName: 'Sharma Traders',
  issueDate: '2026-12-01',
  dueDate: '2026-12-05',
  supplyType: 'intra_state',
  state: 'sent',
  items: [{ description: 'Board', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
  payments: [],
};

describe('InvoiceTable', () => {
  it('links invoice numbers and shows status and balance', () => {
    const html = renderToStaticMarkup(
      <InvoiceTable invoices={[invoiceView(invoice, '2026-12-10')]} linked empty="None" />,
    );
    expect(html).toContain('href="/invoices/inv_1"');
    expect(html).toContain('Overdue · 5d');
    expect(html).toContain('₹1,180.00');
  });

  it('does not link demo rows, and shows the empty state', () => {
    expect(
      renderToStaticMarkup(<InvoiceTable invoices={[invoiceView(invoice, '2026-12-10')]} linked={false} empty="x" />),
    ).not.toContain('href=');
    expect(renderToStaticMarkup(<InvoiceTable invoices={[]} linked empty="No invoices yet." />)).toContain(
      'No invoices yet.',
    );
  });
});

describe('Pagination', () => {
  it('links to the neighbouring pages and disables the ends', () => {
    const html = renderToStaticMarkup(<Pagination page={1} totalPages={3} total={45} href={(p) => `/?page=${p}`} />);
    expect(html).toContain('Page 1 of 3 · 45 in all');
    expect(html).toContain('href="/?page=2"');
    expect(html).toContain('aria-disabled="true"');
  });

  it('is hidden when everything fits on one page', () => {
    expect(renderToStaticMarkup(<Pagination page={1} totalPages={1} total={3} href={() => '/'} />)).toBe('');
  });
});
