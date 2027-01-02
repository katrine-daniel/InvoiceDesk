import 'reflect-metadata';
import {
  formatCreditNoteNumber,
  formatInvoiceNumber,
  formatQuotationNumber,
  paginate,
  type BankImportSummary,
  type BankLine,
  type BankTransactionRecord,
  type BankTransactionsQuery,
  type BillDetail,
  type BillRecord,
  type BusinessProfile,
  type CreditNoteProblem,
  type CustomerRecord,
  pageOf,
  type Invoice,
  type Expense,
  type ListExpensesQuery,
  expenseCategoryTotals,
  type ListProductsQuery,
  type Product,
  type ISODate,
  type RecurringInvoice,
  type InvoiceState,
  type ListRemindersQuery,
  type PaymentProblem,
  type PaymentRecord,
  type Quotation,
  type QuotationState,
  type ReminderRecord,
  type SaveBillInput,
} from '@invoicedesk/shared';
import type { INestApplication, LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  ACCOUNT_STORE,
  EmailTakenError,
  type AccountStore,
  type BusinessPatch,
  type NewBusiness,
  type NewRefreshToken,
  type NewUser,
  type StoredRefreshToken,
  type StoredUser,
} from '../src/auth/account-store';
import { CLOCK } from '../src/auth/auth.service';
import {
  BILL_STORE,
  DuplicateBillFileError,
  type BillIdentity,
  type BillListOptions,
  type BillStore,
  type NewBill,
} from '../src/bills/bill-store';
import { AUTH_CONFIG, type AuthConfig } from '../src/config';
import {
  CUSTOMER_STORE,
  type CustomerData,
  type CustomerListOptions,
  type CustomerPatch,
  type CustomerStore,
} from '../src/customers/customer-store';
import {
  INVOICE_STORE,
  type InvoiceData,
  type InvoiceFilter,
  type InvoiceStore,
  type StoredInvoice,
} from '../src/invoices/invoice-store';
import { PDF_TEXT_READER, UnpdfTextReader, type PdfTextReader } from '../src/bills/pdf-text';
import {
  BANK_STORE,
  type BankStore,
  type MatchResult,
  type SavedImport,
  type UnmatchResult,
} from '../src/bank/bank-store';
import { PAYMENT_STORE, type NewPayment, type PaymentStore } from '../src/payments/payment-store';
import {
  CREDIT_NOTE_STORE,
  type CreditNoteStore,
  type NewCreditNote,
  type StoredCreditNote,
} from '../src/credit-notes/credit-note-store';
import { PRISMA } from '../src/prisma/prisma.module';
import {
  QUOTATION_STORE,
  type QuotationData,
  type QuotationStore,
  type StoredQuotation,
} from '../src/quotations/quotation-store';
import { EXPENSE_STORE, type ExpenseData, type ExpenseStore } from '../src/expenses/expense-store';
import {
  DUPLICATE_NAME,
  PRODUCT_STORE,
  type DuplicateName,
  type ProductData,
  type ProductStore,
} from '../src/products/product-store';
import {
  RECURRING_STORE,
  type RecurringData,
  type RecurringProgress,
  type RecurringStore,
  type StoredRecurring,
} from '../src/recurring/recurring-store';
import { MAILER, type Mailer, type OutgoingEmail } from '../src/reminders/mailer';
import { REMINDER_STORE, type NewReminder, type ReminderStore } from '../src/reminders/reminder-store';
import { setupSwagger } from '../src/swagger';
import { configureApp } from '../src/common/configure-app';
import { JsonLogger } from '../src/common/logging';
import type { RateLimitConfig } from '../src/common/security';

export const testConfig: AuthConfig = {
  jwtSecret: 'test-secret-that-is-long-enough-for-hs256-0123456789',
  accessTokenTtlSeconds: 900,
  refreshTokenTtlSeconds: 30 * 24 * 60 * 60,
  // The lowest bcrypt cost keeps the tests fast; production uses 12.
  bcryptRounds: 4,
};

/** The same contract as PrismaAccountStore, kept in memory. */
export class InMemoryAccountStore implements AccountStore {
  businesses = new Map<string, BusinessProfile>();
  users = new Map<string, StoredUser>();
  tokens = new Map<string, StoredRefreshToken & { tokenHash: string }>();
  private seq = 0;

  private id(prefix: string): string {
    return `${prefix}_${++this.seq}`;
  }

  async findUserByEmail(email: string) {
    return [...this.users.values()].find((u) => u.email === email) ?? null;
  }
  async findUserById(id: string) {
    return this.users.get(id) ?? null;
  }
  async listUsers(businessId: string) {
    return [...this.users.values()].filter((u) => u.businessId === businessId);
  }
  async registerBusiness(business: NewBusiness, owner: NewUser) {
    if (await this.findUserByEmail(owner.email)) throw new EmailTakenError();
    const created: BusinessProfile = {
      id: this.id('biz'),
      name: business.name,
      stateCode: business.stateCode,
      gstin: business.gstin ?? null,
      invoicePrefix: 'INV',
    };
    this.businesses.set(created.id, created);
    const user = await this.createUser(created.id, owner);
    return { business: created, user };
  }
  async createUser(businessId: string, user: NewUser) {
    if (await this.findUserByEmail(user.email)) throw new EmailTakenError();
    const created: StoredUser = { id: this.id('usr'), businessId, ...user };
    this.users.set(created.id, created);
    return created;
  }
  async recordLogin() {}
  async getBusiness(id: string) {
    return this.businesses.get(id) ?? null;
  }
  async updateBusiness(id: string, patch: BusinessPatch) {
    const updated = { ...this.businesses.get(id)!, ...patch };
    this.businesses.set(id, updated);
    return updated;
  }
  async createRefreshToken(token: NewRefreshToken) {
    this.tokens.set(token.tokenHash, { id: this.id('rt'), revokedAt: null, ...token });
  }
  async findRefreshToken(tokenHash: string) {
    return this.tokens.get(tokenHash) ?? null;
  }
  async rotateRefreshToken(oldId: string, next: NewRefreshToken, at: Date) {
    const old = [...this.tokens.values()].find((t) => t.id === oldId);
    if (!old || old.revokedAt) return false;
    old.revokedAt = at;
    await this.createRefreshToken(next);
    return true;
  }
  async revokeRefreshToken(tokenHash: string, at: Date) {
    const token = this.tokens.get(tokenHash);
    if (token && !token.revokedAt) token.revokedAt = at;
  }
  async revokeTokenFamily(familyId: string, at: Date) {
    for (const t of this.tokens.values()) if (t.familyId === familyId && !t.revokedAt) t.revokedAt = at;
  }
  async deleteExpiredRefreshTokens(before: Date) {
    let removed = 0;
    for (const [hash, t] of this.tokens) {
      if (t.expiresAt < before) {
        this.tokens.delete(hash);
        removed += 1;
      }
    }
    return removed;
  }
}

/** The same contract as PrismaCustomerStore, kept in memory. */
export class InMemoryCustomerStore implements CustomerStore {
  customers = new Map<string, CustomerRecord & { businessId: string }>();
  /** Set by the invoice store so delete can refuse customers with invoices. */
  hasInvoices: (customerId: string) => boolean = () => false;
  private seq = 0;

  private find(businessId: string, id: string) {
    const c = this.customers.get(id);
    return c && c.businessId === businessId ? c : null;
  }
  private plain(c: CustomerRecord & { businessId: string }): CustomerRecord {
    const { businessId, ...record } = c;
    return record;
  }
  async list(businessId: string, { search, page, pageSize }: CustomerListOptions) {
    const q = search?.toLowerCase();
    const rows = [...this.customers.values()]
      .filter((c) => c.businessId === businessId)
      .filter((c) => !q || [c.name, c.email, c.phone, c.gstin].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({ ...this.plain(c), invoiceCount: this.hasInvoices(c.id) ? 1 : 0 }));
    return paginate(rows, page, pageSize);
  }
  async get(businessId: string, id: string) {
    const c = this.find(businessId, id);
    return c ? this.plain(c) : null;
  }
  async create(businessId: string, data: CustomerData) {
    const c = { id: `cus_${++this.seq}`, businessId, ...data };
    this.customers.set(c.id, c);
    return this.plain(c);
  }
  async update(businessId: string, id: string, patch: CustomerPatch) {
    const c = this.find(businessId, id);
    if (!c) return null;
    Object.assign(c, patch);
    return this.plain(c);
  }
  async delete(businessId: string, id: string) {
    if (!this.find(businessId, id)) return 'not_found' as const;
    if (this.hasInvoices(id)) return 'has_invoices' as const;
    this.customers.delete(id);
    return 'deleted' as const;
  }
}

/**
 * The same contract as PrismaInvoiceStore, kept in memory. `invoices` maps a business id to its invoices;
 * tests may also put plain invoices there directly. Filtering beyond the business is left to the service.
 */
export class InMemoryInvoiceStore implements InvoiceStore {
  invoices = new Map<string, Invoice[]>();
  notes = new Map<string, string | null>();
  nextNumber = new Map<string, number>();
  /** The schedule and schedule date of drafts written by recurring invoices, by invoice id. */
  recurringLinks = new Map<string, { recurringInvoiceId: string; date: string }>();
  private seq = 0;

  constructor(
    private readonly customers: InMemoryCustomerStore,
    private readonly accounts: InMemoryAccountStore,
  ) {
    customers.hasInvoices = (customerId) =>
      [...this.invoices.values()].some((list) => list.some((i) => i.customerId === customerId));
  }

  private all(businessId: string): Invoice[] {
    if (!this.invoices.has(businessId)) this.invoices.set(businessId, []);
    return this.invoices.get(businessId)!;
  }
  private find(businessId: string, id: string): Invoice | undefined {
    return this.all(businessId).find((i) => i.id === id);
  }
  private withCustomerName(businessId: string, invoice: Invoice): Invoice {
    const customer = invoice.customerId ? this.customers.customers.get(invoice.customerId) : undefined;
    return structuredClone(
      customer && customer.businessId === businessId ? { ...invoice, customerName: customer.name } : invoice,
    );
  }

  async listInvoices(businessId: string, _filter?: InvoiceFilter) {
    return this.all(businessId).map((i) => this.withCustomerName(businessId, i));
  }
  async getInvoice(businessId: string, id: string): Promise<StoredInvoice | null> {
    const invoice = this.find(businessId, id);
    const customer = invoice?.customerId ? await this.customers.get(businessId, invoice.customerId) : null;
    if (!invoice || !customer) return null;
    return { invoice: this.withCustomerName(businessId, invoice), customer, notes: this.notes.get(id) ?? null };
  }
  async createInvoice(businessId: string, data: InvoiceData) {
    const link = data.recurring;
    if (
      link &&
      [...this.recurringLinks.values()].some(
        (l) => l.recurringInvoiceId === link.recurringInvoiceId && l.date === link.date,
      )
    )
      throw new Error('Unique constraint failed on (recurringInvoiceId, recurringDate)');
    const prefix = this.accounts.businesses.get(businessId)?.invoicePrefix ?? 'INV';
    const sequence = this.nextNumber.get(businessId) ?? 1;
    this.nextNumber.set(businessId, sequence + 1);
    const invoice: Invoice = {
      id: `inv_${++this.seq}`,
      number: formatInvoiceNumber(prefix, sequence),
      customerId: data.customerId,
      customerName: '',
      issueDate: data.issueDate,
      dueDate: data.dueDate,
      supplyType: data.supplyType,
      state: 'draft',
      items: structuredClone(data.items),
      payments: [],
    };
    this.all(businessId).push(invoice);
    this.notes.set(invoice.id, data.notes);
    if (link) this.recurringLinks.set(invoice.id, { ...link });
    return invoice.id;
  }
  async updateDraft(businessId: string, id: string, data: Partial<InvoiceData>) {
    const invoice = this.find(businessId, id);
    if (!invoice || invoice.state !== 'draft') return false;
    const { notes, items, ...rest } = data;
    Object.assign(invoice, rest);
    if (items) invoice.items = structuredClone(items);
    if (notes !== undefined) this.notes.set(id, notes);
    return true;
  }
  async changeState(businessId: string, id: string, from: readonly InvoiceState[], to: InvoiceState) {
    const invoice = this.find(businessId, id);
    if (!invoice || !from.includes(invoice.state)) return false;
    invoice.state = to;
    return true;
  }
  async deleteDraft(businessId: string, id: string) {
    const list = this.all(businessId);
    const index = list.findIndex((i) => i.id === id && i.state === 'draft');
    if (index === -1) return false;
    list.splice(index, 1);
    return true;
  }
}

/** The same contract as PrismaBillStore, kept in memory. */
export class InMemoryBillStore implements BillStore {
  async listSavedBetween(businessId: string, from: string, to: string) {
    return [...this.bills.values()]
      .filter((e) => e.businessId === businessId && e.bill.status === 'saved')
      .map(({ bill: { extraction: _extraction, ...record } }) => record)
      .filter((b) => b.billDate !== null && b.billDate >= from && b.billDate <= to);
  }
  bills = new Map<string, { businessId: string; bill: BillDetail; sha256: string; content: Uint8Array }>();
  private seq = 0;

  private find(businessId: string, id: string) {
    const entry = this.bills.get(id);
    return entry && entry.businessId === businessId ? entry : null;
  }
  async list(businessId: string, { status, search, page, pageSize }: BillListOptions) {
    const q = search?.toLowerCase();
    const rows: BillRecord[] = [...this.bills.values()]
      .filter((e) => e.businessId === businessId && (!status || e.bill.status === status))
      .map((e) => e.bill)
      .filter(
        (b) => !q || [b.vendorName, b.vendorGstin, b.billNumber, b.fileName].some((v) => v?.toLowerCase().includes(q)),
      )
      .reverse()
      .map(({ extraction: _extraction, ...record }) => record);
    return paginate(rows, page, pageSize);
  }
  async get(businessId: string, id: string) {
    const entry = this.find(businessId, id);
    return entry ? structuredClone(entry.bill) : null;
  }
  async findByFileHash(businessId: string, sha256: string) {
    return [...this.bills.values()].find((e) => e.businessId === businessId && e.sha256 === sha256)?.bill.id ?? null;
  }
  async create(businessId: string, input: NewBill) {
    const existing = await this.findByFileHash(businessId, input.fileSha256);
    if (existing) throw new DuplicateBillFileError(existing);
    const bill: BillDetail = {
      id: `bill_${++this.seq}`,
      status: 'needs_review',
      ...input.extraction.fields,
      notes: null,
      fileName: input.fileName,
      fileSize: input.fileSize,
      pageCount: input.pageCount,
      uploadedAt: new Date('2026-12-17T06:00:00Z').toISOString(),
      extraction: structuredClone(input.extraction),
    };
    this.bills.set(bill.id, { businessId, bill, sha256: input.fileSha256, content: new Uint8Array(input.content) });
    return structuredClone(bill);
  }
  async findSavedDuplicate(businessId: string, identity: BillIdentity, exceptId: string) {
    const match = [...this.bills.values()].find(
      ({ businessId: b, bill }) =>
        b === businessId &&
        bill.status === 'saved' &&
        bill.id !== exceptId &&
        bill.billNumber === identity.billNumber &&
        (identity.vendorGstin
          ? bill.vendorGstin === identity.vendorGstin
          : bill.vendorName?.toLowerCase() === identity.vendorName.toLowerCase()),
    );
    return match?.bill.id ?? null;
  }
  async save(businessId: string, id: string, data: SaveBillInput) {
    const entry = this.find(businessId, id);
    if (!entry) return null;
    Object.assign(entry.bill, data, {
      vendorGstin: data.vendorGstin ?? null,
      notes: data.notes ?? null,
      status: 'saved',
    });
    return structuredClone(entry.bill);
  }
  async document(businessId: string, id: string) {
    const entry = this.find(businessId, id);
    return entry ? { fileName: entry.bill.fileName, content: entry.content } : null;
  }
  async delete(businessId: string, id: string) {
    return this.find(businessId, id) ? this.bills.delete(id) : false;
  }
}

/** The same contract as PrismaPaymentStore, kept in memory next to the invoices' own payment lists. */
export class InMemoryPaymentStore implements PaymentStore {
  records = new Map<string, PaymentRecord[]>();
  users = new Map<string, string>();
  private seq = 0;

  constructor(
    private readonly invoices: InMemoryInvoiceStore,
    private readonly accounts: InMemoryAccountStore,
  ) {}

  private invoice(businessId: string, invoiceId: string) {
    return this.invoices.invoices.get(businessId)?.find((i) => i.id === invoiceId);
  }
  async list(businessId: string, invoiceId: string) {
    return this.invoice(businessId, invoiceId) ? structuredClone(this.records.get(invoiceId) ?? []) : null;
  }
  async record(
    businessId: string,
    invoiceId: string,
    payment: NewPayment,
    check: (invoice: Invoice) => PaymentProblem | null,
  ) {
    const invoice = this.invoice(businessId, invoiceId);
    if (!invoice) return { status: 'not_found' as const };
    const problem = check(structuredClone(invoice));
    if (problem) return { status: 'refused' as const, problem };
    const record: PaymentRecord = {
      id: `pay_${++this.seq}`,
      date: payment.date,
      amount: payment.amount,
      method: payment.method,
      reference: payment.reference,
      notes: payment.notes,
      recordedBy: this.accounts.users.get(payment.recordedById)?.name ?? null,
      recordedAt: new Date(Date.UTC(2026, 11, 18, 6, 0, this.seq)).toISOString(),
    };
    this.records.set(invoiceId, [...(this.records.get(invoiceId) ?? []), record]);
    invoice.payments.push({ date: payment.date, amount: payment.amount });
    return { status: 'recorded' as const, paymentId: record.id };
  }
  async delete(businessId: string, invoiceId: string, paymentId: string) {
    const invoice = this.invoice(businessId, invoiceId);
    const list = this.records.get(invoiceId) ?? [];
    const record = list.find((p) => p.id === paymentId);
    if (!invoice || !record) return false;
    this.records.set(
      invoiceId,
      list.filter((p) => p !== record),
    );
    const index = invoice.payments.findIndex((p) => p.date === record.date && p.amount === record.amount);
    invoice.payments.splice(index, 1);
    return true;
  }
}

/** The same contract as PrismaCreditNoteStore, kept in memory next to the invoices' own credit lists. */
export class InMemoryCreditNoteStore implements CreditNoteStore {
  records = new Map<string, StoredCreditNote[]>();
  nextNumber = new Map<string, number>();
  private seq = 0;

  constructor(
    private readonly invoices: InMemoryInvoiceStore,
    private readonly accounts: InMemoryAccountStore,
  ) {}

  private invoice(businessId: string, invoiceId: string) {
    return this.invoices.invoices.get(businessId)?.find((i) => i.id === invoiceId);
  }
  async list(businessId: string, invoiceId: string) {
    return this.invoice(businessId, invoiceId) ? structuredClone(this.records.get(invoiceId) ?? []) : null;
  }
  async issue(
    businessId: string,
    invoiceId: string,
    note: NewCreditNote,
    check: (invoice: Invoice) => CreditNoteProblem | null,
  ) {
    const invoice = this.invoice(businessId, invoiceId);
    if (!invoice) return { status: 'not_found' as const };
    const problem = check(structuredClone(invoice));
    if (problem) return { status: 'refused' as const, problem };
    const sequence = this.nextNumber.get(businessId) ?? 1;
    this.nextNumber.set(businessId, sequence + 1);
    const record: StoredCreditNote = {
      id: `cn_${++this.seq}`,
      number: formatCreditNoteNumber(sequence),
      date: note.date,
      reason: note.reason,
      items: structuredClone(note.items),
      createdBy: this.accounts.users.get(note.createdById)?.name ?? null,
      createdAt: new Date(Date.UTC(2026, 11, 18, 7, 0, this.seq)).toISOString(),
    };
    this.records.set(invoiceId, [...(this.records.get(invoiceId) ?? []), record]);
    invoice.credits = [
      ...(invoice.credits ?? []),
      { id: record.id, number: record.number, date: note.date, items: structuredClone(note.items) },
    ];
    return { status: 'issued' as const, creditNoteId: record.id, number: record.number };
  }
}

/** The same contract as PrismaQuotationStore, kept in memory; conversions go through the invoice store. */
export class InMemoryQuotationStore implements QuotationStore {
  quotations = new Map<string, Quotation[]>();
  notes = new Map<string, string | null>();
  nextNumber = new Map<string, number>();
  private seq = 0;

  constructor(
    private readonly customers: InMemoryCustomerStore,
    private readonly invoices: InMemoryInvoiceStore,
  ) {}

  private all(businessId: string): Quotation[] {
    if (!this.quotations.has(businessId)) this.quotations.set(businessId, []);
    return this.quotations.get(businessId)!;
  }
  private find(businessId: string, id: string) {
    return this.all(businessId).find((q) => q.id === id);
  }
  private withCustomerName(q: Quotation): Quotation {
    return structuredClone({ ...q, customerName: this.customers.customers.get(q.customerId)?.name ?? '' });
  }

  async list(businessId: string) {
    return this.all(businessId).map((q) => this.withCustomerName(q));
  }
  async get(businessId: string, id: string): Promise<StoredQuotation | null> {
    const quotation = this.find(businessId, id);
    const customer = quotation ? await this.customers.get(businessId, quotation.customerId) : null;
    if (!quotation || !customer) return null;
    const invoice = quotation.invoiceId
      ? this.invoices.invoices.get(businessId)?.find((i) => i.id === quotation.invoiceId)
      : undefined;
    return {
      quotation: this.withCustomerName(quotation),
      customer,
      notes: this.notes.get(id) ?? null,
      invoiceNumber: invoice?.number ?? null,
    };
  }
  async create(businessId: string, data: QuotationData) {
    const sequence = this.nextNumber.get(businessId) ?? 1;
    this.nextNumber.set(businessId, sequence + 1);
    const quotation: Quotation = {
      id: `quo_${++this.seq}`,
      number: formatQuotationNumber(sequence),
      customerId: data.customerId,
      customerName: '',
      issueDate: data.issueDate,
      validUntil: data.validUntil,
      supplyType: data.supplyType,
      state: 'draft',
      items: structuredClone(data.items),
      invoiceId: null,
    };
    this.all(businessId).push(quotation);
    this.notes.set(quotation.id, data.notes);
    return quotation.id;
  }
  async updateDraft(businessId: string, id: string, data: Partial<QuotationData>) {
    const quotation = this.find(businessId, id);
    if (!quotation || quotation.state !== 'draft') return false;
    const { notes, items, ...rest } = data;
    Object.assign(quotation, rest);
    if (items) quotation.items = structuredClone(items);
    if (notes !== undefined) this.notes.set(id, notes);
    return true;
  }
  async changeState(businessId: string, id: string, from: readonly QuotationState[], to: QuotationState) {
    const quotation = this.find(businessId, id);
    if (!quotation || !from.includes(quotation.state)) return false;
    quotation.state = to;
    return true;
  }
  async deleteDraft(businessId: string, id: string) {
    const list = this.all(businessId);
    const index = list.findIndex((q) => q.id === id && q.state === 'draft');
    if (index < 0) return false;
    list.splice(index, 1);
    return true;
  }
  async convert(
    businessId: string,
    id: string,
    from: readonly QuotationState[],
    invoice: (quotation: Quotation) => InvoiceData,
  ) {
    const quotation = this.find(businessId, id);
    if (!quotation || !from.includes(quotation.state)) return null;
    quotation.state = 'converted';
    const invoiceId = await this.invoices.createInvoice(businessId, invoice(this.withCustomerName(quotation)));
    quotation.invoiceId = invoiceId;
    return invoiceId;
  }
}

/** The same contract as PrismaReminderStore, kept in memory. */
/** The same contract as PrismaRecurringStore, kept in memory; drafts go through the invoice store. */
export class InMemoryRecurringStore implements RecurringStore {
  schedules = new Map<string, (RecurringInvoice & { businessId: string; notes: string | null })[]>();
  private seq = 0;

  constructor(
    private readonly customers: InMemoryCustomerStore,
    private readonly invoices: InMemoryInvoiceStore,
  ) {}

  private all(businessId: string) {
    if (!this.schedules.has(businessId)) this.schedules.set(businessId, []);
    return this.schedules.get(businessId)!;
  }
  private find(businessId: string, id: string) {
    return this.all(businessId).find((r) => r.id === id);
  }
  private core(r: RecurringInvoice & { businessId: string; notes: string | null }): RecurringInvoice {
    const { businessId: _b, notes: _n, ...rest } = r;
    return structuredClone({ ...rest, customerName: this.customers.customers.get(r.customerId)?.name ?? '' });
  }

  async list(businessId: string, filter: { search?: string } = {}) {
    const search = filter.search?.toLowerCase();
    return this.all(businessId)
      .map((r) => this.core(r))
      .filter((r) => !search || r.customerName.toLowerCase().includes(search));
  }
  async get(businessId: string, id: string): Promise<StoredRecurring | null> {
    const r = this.find(businessId, id);
    const customer = r ? await this.customers.get(businessId, r.customerId) : null;
    if (!r || !customer) return null;
    const invoices = (this.invoices.invoices.get(businessId) ?? [])
      .filter((i) => this.invoices.recurringLinks.get(i.id)?.recurringInvoiceId === id)
      .map((i) => ({ id: i.id, number: i.number, issueDate: i.issueDate, state: i.state }))
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
    return { recurring: this.core(r), customer, notes: r.notes, invoices };
  }
  async create(businessId: string, data: RecurringData) {
    const id = `rec_${++this.seq}`;
    this.all(businessId).push({
      ...structuredClone(data),
      id,
      businessId,
      customerName: '',
      paused: false,
      lastDate: null,
    });
    return id;
  }
  async update(businessId: string, id: string, lastDate: ISODate | null, data: Partial<RecurringData>) {
    const r = this.find(businessId, id);
    if (!r || r.lastDate !== lastDate) return false;
    Object.assign(r, structuredClone(data));
    return true;
  }
  async setPaused(businessId: string, id: string, paused: boolean, nextDate: ISODate | null) {
    const r = this.find(businessId, id);
    if (!r || r.paused === paused) return false;
    r.paused = paused;
    r.nextDate = nextDate;
    return true;
  }
  async delete(businessId: string, id: string) {
    const list = this.all(businessId);
    const index = list.findIndex((r) => r.id === id);
    if (index === -1) return false;
    list.splice(index, 1);
    for (const [invoiceId, link] of this.invoices.recurringLinks) {
      if (link.recurringInvoiceId === id) this.invoices.recurringLinks.delete(invoiceId);
    }
    return true;
  }
  async listDue(today: ISODate) {
    return [...this.schedules.values()]
      .flat()
      .filter((r) => !r.paused && r.nextDate !== null && r.nextDate <= today)
      .map((r) => ({ businessId: r.businessId, id: r.id }));
  }
  async generate(
    businessId: string,
    id: string,
    expectedNext: ISODate,
    drafts: InvoiceData[],
    progress: RecurringProgress,
  ) {
    const r = this.find(businessId, id);
    if (!r || r.paused || r.nextDate !== expectedNext) return null;
    r.nextDate = progress.nextDate;
    r.lastDate = progress.lastDate;
    const ids: string[] = [];
    for (const draft of drafts) ids.push(await this.invoices.createInvoice(businessId, draft));
    return ids;
  }
}

/** The same contract as PrismaProductStore, kept in memory; names are unique per business, ignoring case. */
export class InMemoryProductStore implements ProductStore {
  products = new Map<string, Product & { businessId: string }>();
  private seq = 0;

  private of(businessId: string) {
    return [...this.products.values()].filter((p) => p.businessId === businessId);
  }
  private plain({ businessId: _b, ...product }: Product & { businessId: string }): Product {
    return structuredClone(product);
  }

  async list(businessId: string, { search, kind, page, pageSize }: ListProductsQuery) {
    const needle = search?.toLowerCase();
    const rows = this.of(businessId)
      .filter((p) => !kind || p.kind === kind)
      .filter((p) => !needle || p.name.toLowerCase().includes(needle) || (p.code ?? '').includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => this.plain(p));
    return pageOf(rows.slice((page - 1) * pageSize, page * pageSize), rows.length, page, pageSize);
  }
  async get(businessId: string, id: string) {
    const product = this.products.get(id);
    return product && product.businessId === businessId ? this.plain(product) : null;
  }
  async nameTaken(businessId: string, name: string, exceptId?: string) {
    return this.of(businessId).some((p) => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase());
  }
  async create(businessId: string, data: ProductData): Promise<Product | DuplicateName> {
    if (this.of(businessId).some((p) => p.name === data.name)) return DUPLICATE_NAME;
    const product = { ...structuredClone(data), id: `prd_${++this.seq}`, businessId };
    this.products.set(product.id, product);
    return this.plain(product);
  }
  async update(businessId: string, id: string, patch: Partial<ProductData>) {
    const product = this.products.get(id);
    if (!product || product.businessId !== businessId) return null;
    if (patch.name !== undefined && this.of(businessId).some((p) => p.id !== id && p.name === patch.name))
      return DUPLICATE_NAME;
    Object.assign(product, structuredClone(patch));
    return this.plain(product);
  }
  async delete(businessId: string, id: string) {
    const product = this.products.get(id);
    if (!product || product.businessId !== businessId) return false;
    return this.products.delete(id);
  }
}

/** The same contract as PrismaExpenseStore, kept in memory. */
export class InMemoryExpenseStore implements ExpenseStore {
  expenses = new Map<string, Expense & { businessId: string; seq: number }>();
  private seq = 0;

  private of(businessId: string) {
    return [...this.expenses.values()].filter((e) => e.businessId === businessId);
  }
  private plain({ businessId: _b, seq: _s, ...expense }: Expense & { businessId: string; seq: number }): Expense {
    return structuredClone(expense);
  }

  async list(businessId: string, { from, to, category, search, page, pageSize }: ListExpensesQuery) {
    const needle = search?.toLowerCase();
    const matching = this.of(businessId)
      .filter((e) => (!from || e.date >= from) && (!to || e.date <= to) && (!category || e.category === category))
      .filter(
        (e) =>
          !needle ||
          (e.payee ?? '').toLowerCase().includes(needle) ||
          (e.description ?? '').toLowerCase().includes(needle),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq);
    const byCategory = expenseCategoryTotals(matching);
    return {
      ...pageOf(
        matching.slice((page - 1) * pageSize, page * pageSize).map((e) => this.plain(e)),
        matching.length,
        page,
        pageSize,
      ),
      amount: byCategory.reduce((sum, c) => sum + c.amount, 0),
      byCategory,
    };
  }
  async listBetween(businessId: string, from: ISODate, to: ISODate) {
    return this.of(businessId)
      .filter((e) => e.date >= from && e.date <= to)
      .map((e) => this.plain(e));
  }
  async get(businessId: string, id: string) {
    const expense = this.expenses.get(id);
    return expense && expense.businessId === businessId ? this.plain(expense) : null;
  }
  async create(businessId: string, data: ExpenseData) {
    const seq = ++this.seq;
    const expense = { ...structuredClone(data), id: `exp_${seq}`, businessId, seq };
    this.expenses.set(expense.id, expense);
    return this.plain(expense);
  }
  async update(businessId: string, id: string, patch: Partial<ExpenseData>) {
    const expense = this.expenses.get(id);
    if (!expense || expense.businessId !== businessId) return null;
    Object.assign(expense, structuredClone(patch));
    return this.plain(expense);
  }
  async delete(businessId: string, id: string) {
    const expense = this.expenses.get(id);
    if (!expense || expense.businessId !== businessId) return false;
    return this.expenses.delete(id);
  }
}

export class InMemoryReminderStore implements ReminderStore {
  rows: (ReminderRecord & { businessId: string; attempts: number })[] = [];
  private seq = 0;

  constructor(
    private readonly invoices: InMemoryInvoiceStore,
    private readonly customers: InMemoryCustomerStore,
  ) {}

  async businessesWithSentInvoices() {
    return [...this.invoices.invoices.entries()]
      .filter(([, list]) => list.some((i) => i.state === 'sent'))
      .map(([businessId]) => businessId);
  }
  async openInvoices(businessId: string) {
    const list = await this.invoices.listInvoices(businessId);
    return list
      .filter((i) => i.state === 'sent')
      .map((invoice) => ({
        invoice,
        customerEmail: invoice.customerId ? (this.customers.customers.get(invoice.customerId)?.email ?? null) : null,
      }));
  }
  async claimedKeys(businessId: string, invoiceIds: string[]) {
    return new Set(
      this.rows
        .filter((r) => r.businessId === businessId && invoiceIds.includes(r.invoiceId) && r.status !== 'failed')
        .map((r) => `${r.invoiceId}:${r.kind}:${r.offsetDays}`),
    );
  }
  async claim(businessId: string, reminder: NewReminder) {
    const existing = this.rows.find(
      (r) => r.invoiceId === reminder.invoiceId && r.kind === reminder.kind && r.offsetDays === reminder.offsetDays,
    );
    if (existing) {
      if (existing.businessId !== businessId || existing.status !== 'failed') return null;
      Object.assign(existing, { status: 'pending', error: null, attempts: existing.attempts + 1 }, reminder);
      return existing.id;
    }
    const invoice = this.invoices.invoices.get(businessId)?.find((i) => i.id === reminder.invoiceId);
    const customer = invoice?.customerId ? this.customers.customers.get(invoice.customerId) : undefined;
    const row = {
      id: `rem_${++this.seq}`,
      businessId,
      ...reminder,
      invoiceNumber: invoice?.number ?? '',
      customerName: customer?.name ?? '',
      status: 'pending' as const,
      error: null,
      attempts: 1,
      createdAt: new Date(Date.UTC(2026, 11, 18, 6, 0, this.seq)).toISOString(),
      sentAt: null,
    };
    this.rows.push(row);
    return row.id;
  }
  async markSent(id: string, at: Date) {
    Object.assign(
      this.rows.find((r) => r.id === id)!,
      { status: 'sent', sentAt: at.toISOString(), error: null },
    );
  }
  async markFailed(id: string, error: string) {
    Object.assign(
      this.rows.find((r) => r.id === id)!,
      { status: 'failed', error },
    );
  }
  async list(businessId: string, query: ListRemindersQuery) {
    const rows = this.rows
      .filter(
        (r) =>
          r.businessId === businessId &&
          (!query.invoiceId || r.invoiceId === query.invoiceId) &&
          (!query.status || r.status === query.status),
      )
      .reverse()
      .map(({ businessId: _b, attempts: _a, ...record }) => record);
    return paginate(rows, query.page, query.pageSize);
  }
}

/** Records every email instead of sending it; `failFor` makes sending to an address throw. */
export class FakeMailer implements Mailer {
  sent: OutgoingEmail[] = [];
  failFor = new Set<string>();

  async send(email: OutgoingEmail) {
    if (this.failFor.has(email.to)) throw new Error('SMTP server refused the message');
    this.sent.push(email);
    return { messageId: `fake-${this.sent.length}` };
  }
}

/** The same contract as PrismaBankStore, kept in memory. */
export class InMemoryBankStore implements BankStore {
  imports: (BankImportSummary & { businessId: string })[] = [];
  transactions: (BankTransactionRecord & { businessId: string; fingerprint: string })[] = [];
  private seq = 0;

  constructor(
    private readonly accounts: InMemoryAccountStore,
    private readonly invoices: InMemoryInvoiceStore,
    private readonly payments: InMemoryPaymentStore,
  ) {}

  async existing(businessId: string, fingerprints: string[]): Promise<Set<string>> {
    const wanted = new Set(fingerprints);
    return new Set(
      this.transactions
        .filter((t) => t.businessId === businessId && wanted.has(t.fingerprint))
        .map((t) => t.fingerprint),
    );
  }

  async save(businessId: string, uploadedById: string, fileName: string, lines: BankLine[]): Promise<SavedImport> {
    const known = await this.existing(
      businessId,
      lines.map((l) => l.fingerprint),
    );
    const id = `imp_${++this.seq}`;
    const fresh = lines.filter((l) => !known.has(l.fingerprint));
    for (const l of fresh) {
      this.transactions.push({
        id: `btx_${++this.seq}`,
        businessId,
        importId: id,
        date: l.date,
        description: l.description,
        reference: l.reference,
        amount: l.amount,
        fingerprint: l.fingerprint,
        match: null,
      });
    }
    const summary: BankImportSummary = {
      id,
      fileName,
      lineCount: fresh.length,
      duplicateCount: lines.length - fresh.length,
      uploadedBy: this.accounts.users.get(uploadedById)?.name ?? null,
      createdAt: new Date(Date.UTC(2026, 11, 15, 6, 0, this.seq)).toISOString(),
    };
    this.imports.push({ ...summary, businessId });
    return { import: summary, stored: new Set(fresh.map((l) => l.fingerprint)) };
  }

  async listImports(businessId: string): Promise<BankImportSummary[]> {
    return this.imports
      .filter((i) => i.businessId === businessId)
      .reverse()
      .map(({ businessId: _b, ...i }) => i);
  }

  async listTransactions(businessId: string, query: BankTransactionsQuery): Promise<BankTransactionRecord[]> {
    return this.transactions
      .filter(
        (t) =>
          t.businessId === businessId && (!query.from || t.date >= query.from) && (!query.to || t.date <= query.to),
      )
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(({ businessId: _b, fingerprint: _f, ...t }) => structuredClone(t));
  }

  async listUnmatched(businessId: string): Promise<BankTransactionRecord[]> {
    return (await this.listTransactions(businessId, {})).filter((t) => t.amount > 0 && !t.match);
  }

  async match(
    businessId: string,
    transactionId: string,
    invoiceId: string,
    recordedById: string,
    check: (invoice: Invoice, line: BankTransactionRecord) => PaymentProblem | null,
  ): Promise<MatchResult> {
    const line = this.transactions.find((t) => t.id === transactionId && t.businessId === businessId);
    if (!line) return { status: 'not_found' };
    if (line.match) return { status: 'already_matched' };
    if (line.amount <= 0) return { status: 'money_out' };
    const result = await this.payments.record(
      businessId,
      invoiceId,
      {
        date: line.date,
        amount: line.amount,
        method: 'bank_transfer',
        reference: line.reference,
        notes: `Bank statement: ${line.description}`,
        recordedById,
      },
      (invoice) => check(invoice, line),
    );
    if (result.status === 'not_found') return { status: 'invoice_not_found' };
    if (result.status === 'refused') return result;
    const number = this.invoices.invoices.get(businessId)!.find((i) => i.id === invoiceId)!.number;
    line.match = { paymentId: result.paymentId, invoiceId, invoiceNumber: number };
    return { status: 'matched', paymentId: result.paymentId };
  }

  async unmatch(businessId: string, transactionId: string): Promise<UnmatchResult> {
    const line = this.transactions.find((t) => t.id === transactionId && t.businessId === businessId);
    if (!line) return { status: 'not_found' };
    if (!line.match) return { status: 'not_matched' };
    const { invoiceId, paymentId } = line.match;
    await this.payments.delete(businessId, invoiceId, paymentId);
    line.match = null;
    return { status: 'unmatched', invoiceId };
  }
}

export interface TestApp {
  app: INestApplication;
  store: InMemoryAccountStore;
  customers: InMemoryCustomerStore;
  invoiceStore: InMemoryInvoiceStore;
  bills: InMemoryBillStore;
  payments: InMemoryPaymentStore;
  creditNotes: InMemoryCreditNoteStore;
  quotations: InMemoryQuotationStore;
  recurring: InMemoryRecurringStore;
  products: InMemoryProductStore;
  expenses: InMemoryExpenseStore;
  reminders: InMemoryReminderStore;
  bank: InMemoryBankStore;
  mailer: FakeMailer;
  /** Invoices per business id; the fake store only returns the asked-for business's invoices. */
  invoices: Map<string, Invoice[]>;
  clock: { now: Date };
  http: () => ReturnType<typeof request>;
}

/** The real AppModule (guards, pipes, modules) with the database swapped for in-memory fakes. */
export async function createTestApp(
  overrides: { pdfReader?: PdfTextReader; rateLimit?: Partial<RateLimitConfig>; logger?: LoggerService } = {},
): Promise<TestApp> {
  const store = new InMemoryAccountStore();
  const customers = new InMemoryCustomerStore();
  const invoiceStore = new InMemoryInvoiceStore(customers, store);
  const bills = new InMemoryBillStore();
  const payments = new InMemoryPaymentStore(invoiceStore, store);
  const creditNotes = new InMemoryCreditNoteStore(invoiceStore, store);
  const quotations = new InMemoryQuotationStore(customers, invoiceStore);
  const recurring = new InMemoryRecurringStore(customers, invoiceStore);
  const products = new InMemoryProductStore();
  const expenses = new InMemoryExpenseStore();
  const reminders = new InMemoryReminderStore(invoiceStore, customers);
  const bank = new InMemoryBankStore(store, invoiceStore, payments);
  const mailer = new FakeMailer();
  const clock = { now: new Date('2026-12-15T06:00:00Z') };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PRISMA)
    .useValue({ $disconnect: async () => {} })
    .overrideProvider(AUTH_CONFIG)
    .useValue(testConfig)
    .overrideProvider(ACCOUNT_STORE)
    .useValue(store)
    .overrideProvider(CUSTOMER_STORE)
    .useValue(customers)
    .overrideProvider(INVOICE_STORE)
    .useValue(invoiceStore)
    .overrideProvider(BILL_STORE)
    .useValue(bills)
    .overrideProvider(PAYMENT_STORE)
    .useValue(payments)
    .overrideProvider(CREDIT_NOTE_STORE)
    .useValue(creditNotes)
    .overrideProvider(QUOTATION_STORE)
    .useValue(quotations)
    .overrideProvider(RECURRING_STORE)
    .useValue(recurring)
    .overrideProvider(PRODUCT_STORE)
    .useValue(products)
    .overrideProvider(EXPENSE_STORE)
    .useValue(expenses)
    .overrideProvider(REMINDER_STORE)
    .useValue(reminders)
    .overrideProvider(BANK_STORE)
    .useValue(bank)
    .overrideProvider(MAILER)
    .useValue(mailer)
    .overrideProvider(PDF_TEXT_READER)
    .useValue(overrides.pdfReader ?? new UnpdfTextReader())
    .overrideProvider(CLOCK)
    .useValue(() => clock.now)
    .compile();
  const app = moduleRef.createNestApplication({ logger: process.env.TEST_LOG ? ['error'] : false });
  configureApp(app, {
    logger: overrides.logger ?? new JsonLogger('fatal', () => {}),
    rateLimit: { enabled: false, windowMs: 60_000, max: 300, authMax: 10, ...overrides.rateLimit },
  });
  setupSwagger(app);
  await app.init();
  return {
    app,
    store,
    customers,
    invoiceStore,
    bills,
    payments,
    creditNotes,
    quotations,
    recurring,
    products,
    expenses,
    reminders,
    bank,
    mailer,
    invoices: invoiceStore.invoices,
    clock,
    http: () => request(app.getHttpServer()),
  };
}

export const signUp = {
  businessName: 'Asha Tailors (demo)',
  stateCode: '27',
  name: 'Asha',
  email: 'asha@example.com',
  password: 'stitch-2026',
};

/** Registers a business and returns its id and the owner's access token. */
export async function registerBusiness(
  t: TestApp,
  overrides: Partial<typeof signUp> = {},
): Promise<{ businessId: string; accessToken: string; refreshToken: string }> {
  const res = await t
    .http()
    .post('/api/auth/register')
    .send({ ...signUp, ...overrides })
    .expect(201);
  return {
    businessId: res.body.business.id,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}
