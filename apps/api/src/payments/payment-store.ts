import { fromISODate, invoiceDetails, toCoreInvoice, toISODate, type PrismaClient } from '@invoicedesk/db';
import type { Invoice, ISODate, Paise, PaymentMethod, PaymentProblem, PaymentRecord } from '@invoicedesk/shared';

export interface NewPayment {
  date: ISODate;
  amount: Paise;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  recordedById: string;
}

export type RecordPaymentResult =
  { status: 'recorded'; paymentId: string } | { status: 'refused'; problem: PaymentProblem } | { status: 'not_found' };

/**
 * Payments of one business's invoices. Every method takes the business id; an invoice of another business
 * is treated exactly like one that does not exist. Tests use an in-memory version.
 */
export interface PaymentStore {
  /** The invoice's payments, or null when there is no such invoice in the business. */
  list(businessId: string, invoiceId: string): Promise<PaymentRecord[] | null>;
  /**
   * Records a payment if `check` finds nothing wrong with it. The invoice is locked while `check` runs and
   * the payment is inserted, so two payments recorded at once are checked one after the other and can never
   * take the balance below zero.
   */
  record(
    businessId: string,
    invoiceId: string,
    payment: NewPayment,
    check: (invoice: Invoice) => PaymentProblem | null,
  ): Promise<RecordPaymentResult>;
  /** Deletes one payment of the invoice. False when there is no such payment. */
  delete(businessId: string, invoiceId: string, paymentId: string): Promise<boolean>;
}

export const PAYMENT_STORE = Symbol('PAYMENT_STORE');

/** Reads and writes payments in PostgreSQL. */
export class PrismaPaymentStore implements PaymentStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, invoiceId: string): Promise<PaymentRecord[] | null> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, businessId },
      select: {
        payments: {
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
          include: { recordedBy: { select: { name: true } } },
        },
      },
    });
    if (!invoice) return null;
    return invoice.payments.map((p) => ({
      id: p.id,
      date: toISODate(p.date),
      amount: p.amount,
      method: p.method,
      reference: p.reference,
      notes: p.notes,
      recordedBy: p.recordedBy?.name ?? null,
      recordedAt: p.createdAt.toISOString(),
    }));
  }

  record(
    businessId: string,
    invoiceId: string,
    payment: NewPayment,
    check: (invoice: Invoice) => PaymentProblem | null,
  ): Promise<RecordPaymentResult> {
    return this.prisma.$transaction(async (tx) => {
      // Row lock on the invoice until the transaction ends: a second payment for the same invoice waits here
      // and then sees this one when it reads the payments below.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} AND "businessId" = ${businessId} FOR UPDATE`;
      if (locked.length === 0) return { status: 'not_found' as const };
      const row = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceDetails });
      const problem = check(toCoreInvoice(row));
      if (problem) return { status: 'refused' as const, problem };
      const created = await tx.payment.create({
        data: {
          invoiceId,
          date: fromISODate(payment.date),
          amount: payment.amount,
          method: payment.method,
          reference: payment.reference,
          notes: payment.notes,
          recordedById: payment.recordedById,
        },
        select: { id: true },
      });
      return { status: 'recorded' as const, paymentId: created.id };
    });
  }

  async delete(businessId: string, invoiceId: string, paymentId: string): Promise<boolean> {
    const { count } = await this.prisma.payment.deleteMany({
      where: { id: paymentId, invoiceId, invoice: { businessId } },
    });
    return count > 0;
  }
}
