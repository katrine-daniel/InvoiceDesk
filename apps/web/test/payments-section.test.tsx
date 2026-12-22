import { paymentHistory, type PaymentRecord } from '@invoicedesk/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The forms post to server actions; rendering only needs something to point at.
vi.mock('../app/invoices/actions', () => ({
  recordPaymentAction: async () => {},
  deletePaymentAction: async () => {},
}));

const { PaymentsSection, RemindersTable } = await import('../components/Payments');

const payment: PaymentRecord = {
  id: 'pay_1',
  date: '2026-12-10',
  amount: 50_000,
  method: 'bank_transfer',
  reference: 'UTR-77',
  notes: null,
  recordedBy: 'Asha',
  recordedAt: '2026-12-10T06:00:00.000Z',
};

describe('PaymentsSection', () => {
  it('lists payments with the running balance and offers the rest as the next payment', () => {
    const history = {
      ...paymentHistory('inv_1', 118_000, [payment]),
      invoiceNumber: 'INV-0001',
      status: 'partially_paid' as const,
    };
    const html = renderToStaticMarkup(
      <PaymentsSection invoiceId="inv_1" issueDate="2026-12-01" history={history} today="2026-12-18" />,
    );
    expect(html).toContain('Bank transfer');
    expect(html).toContain('UTR-77');
    expect(html).toContain('by Asha');
    expect(html).toContain('₹680.00');
    expect(html).toContain('Record a payment');
    expect(html).toContain('value="680.00"');
    expect(html).toContain('max="2026-12-18"');
  });

  it('hides the form once the invoice is paid', () => {
    const history = {
      ...paymentHistory('inv_1', 50_000, [payment]),
      invoiceNumber: 'INV-0001',
      status: 'paid' as const,
    };
    const html = renderToStaticMarkup(
      <PaymentsSection invoiceId="inv_1" issueDate="2026-12-01" history={history} today="2026-12-18" />,
    );
    expect(html).not.toContain('Record a payment');
    expect(html).toContain('Remove');
  });
});

describe('RemindersTable', () => {
  it('shows each reminder and why one failed', () => {
    const html = renderToStaticMarkup(
      <RemindersTable
        showInvoice
        reminders={[
          {
            id: 'rem_1',
            invoiceId: 'inv_1',
            invoiceNumber: 'INV-0001',
            customerName: 'Sharma Traders',
            recipient: 'accounts@sharma.example',
            kind: 'overdue',
            offsetDays: 7,
            status: 'failed',
            subject: 'Overdue: invoice INV-0001',
            error: 'Connection refused',
            createdAt: '2026-12-18T04:00:00.000Z',
            sentAt: null,
          },
        ]}
      />,
    );
    expect(html).toContain('7 days overdue');
    expect(html).toContain('href="/invoices/inv_1"');
    expect(html).toContain('Connection refused');
    expect(renderToStaticMarkup(<RemindersTable reminders={[]} showInvoice={false} />)).toContain('No reminders');
  });
});
