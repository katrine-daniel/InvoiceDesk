import {
  amountCredited,
  balanceDue,
  checkPayment,
  invoiceStatus,
  invoiceTotals,
  paymentHistory,
  type InvoicePayments,
  type ISODate,
  type RecordPaymentInput,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { INVOICE_STORE, type InvoiceStore } from '../invoices/invoice-store';
import { PAYMENT_STORE, type PaymentStore } from './payment-store';

const NOT_FOUND = 'Invoice not found';

/**
 * Full and part payments of sent invoices. The payment status (partially paid, paid, overdue) is never
 * stored: it follows from the payments, so recording or removing one updates it at once.
 */
@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PAYMENT_STORE) private readonly payments: PaymentStore,
    @Inject(INVOICE_STORE) private readonly invoices: InvoiceStore,
  ) {}

  async history(businessId: string, invoiceId: string, today: ISODate): Promise<InvoicePayments> {
    const [stored, payments] = await Promise.all([
      this.invoices.getInvoice(businessId, invoiceId),
      this.payments.list(businessId, invoiceId),
    ]);
    if (!stored || !payments) throw new NotFoundException(NOT_FOUND);
    const { invoice } = stored;
    return {
      ...paymentHistory(
        invoice.id,
        invoiceTotals(invoice.items, invoice.supplyType).total,
        payments,
        amountCredited(invoice),
      ),
      invoiceNumber: invoice.number,
      status: invoiceStatus(invoice, today),
    };
  }

  async record(
    businessId: string,
    invoiceId: string,
    userId: string,
    input: RecordPaymentInput,
    today: ISODate,
  ): Promise<InvoicePayments> {
    const result = await this.payments.record(
      businessId,
      invoiceId,
      {
        date: input.date,
        amount: input.amount,
        method: input.method,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        recordedById: userId,
      },
      // Runs inside the store's transaction, against the invoice as it is with the row locked.
      (invoice) => checkPayment({ ...invoice, balanceDue: balanceDue(invoice) }, input, today),
    );
    if (result.status === 'not_found') throw new NotFoundException(NOT_FOUND);
    if (result.status === 'refused') {
      const { field, message } = result.problem;
      if (field === 'invoice') throw new ConflictException(message);
      throw new BadRequestException({
        statusCode: 400,
        message: 'Some fields are not valid',
        errors: { [field]: message },
      });
    }
    return this.history(businessId, invoiceId, today);
  }

  /** Removes a payment recorded by mistake; the balance and status go back to what they were. */
  async delete(businessId: string, invoiceId: string, paymentId: string, today: ISODate): Promise<InvoicePayments> {
    if (!(await this.payments.delete(businessId, invoiceId, paymentId))) {
      throw new NotFoundException('Payment not found');
    }
    return this.history(businessId, invoiceId, today);
  }
}
