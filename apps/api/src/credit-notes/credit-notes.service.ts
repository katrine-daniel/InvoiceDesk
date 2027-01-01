import {
  amountCredited,
  amountPaid,
  balanceDue,
  checkCreditNote,
  creditNoteItems,
  creditNoteRecord,
  invoiceStatus,
  invoiceTotals,
  type CreateCreditNoteInput,
  type InvoiceCreditNotes,
  type ISODate,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { INVOICE_STORE, type InvoiceStore } from '../invoices/invoice-store';
import { CREDIT_NOTE_STORE, type CreditNoteStore } from './credit-note-store';

const NOT_FOUND = 'Invoice not found';

/**
 * Credit notes against sent invoices. Like payments, they are never subtracted in the database: the balance,
 * the payment status and the GST report all follow from the stored notes, so a new one counts everywhere at once.
 */
@Injectable()
export class CreditNotesService {
  constructor(
    @Inject(CREDIT_NOTE_STORE) private readonly notes: CreditNoteStore,
    @Inject(INVOICE_STORE) private readonly invoices: InvoiceStore,
  ) {}

  async list(businessId: string, invoiceId: string, today: ISODate): Promise<InvoiceCreditNotes> {
    const [stored, notes] = await Promise.all([
      this.invoices.getInvoice(businessId, invoiceId),
      this.notes.list(businessId, invoiceId),
    ]);
    if (!stored || !notes) throw new NotFoundException(NOT_FOUND);
    const { invoice } = stored;
    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      status: invoiceStatus(invoice, today),
      total: invoiceTotals(invoice.items, invoice.supplyType).total,
      credited: amountCredited(invoice),
      amountPaid: amountPaid(invoice),
      balanceDue: invoice.state === 'sent' ? balanceDue(invoice) : 0,
      creditNotes: notes.map((note) => creditNoteRecord(note, invoice.supplyType)),
    };
  }

  async issue(
    businessId: string,
    invoiceId: string,
    userId: string,
    input: CreateCreditNoteInput,
    today: ISODate,
  ): Promise<InvoiceCreditNotes> {
    const items = creditNoteItems(input);
    const result = await this.notes.issue(
      businessId,
      invoiceId,
      { date: input.date, reason: input.reason, items, createdById: userId },
      // Runs inside the store's transaction, against the invoice as it is with the row locked.
      (invoice) => checkCreditNote(invoice, balanceDue(invoice), { date: input.date, items }, today),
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
    return this.list(businessId, invoiceId, today);
  }
}
