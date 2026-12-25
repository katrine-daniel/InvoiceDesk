import { fromISODate, invoiceDetails, toCoreInvoice, toISODate, type PrismaClient } from '@invoicedesk/db';
import type {
  BankImportSummary,
  BankLine,
  BankTransactionRecord,
  BankTransactionsQuery,
  Invoice,
  PaymentProblem,
} from '@invoicedesk/shared';

export interface SavedImport {
  import: BankImportSummary;
  /** Fingerprints of the lines that were stored; the others were already there. */
  stored: Set<string>;
}

/**
 * Bank statement uploads and their lines, per business. Every method takes the business id. Tests use an
 * in-memory version.
 */
export interface BankStore {
  /** Which of these fingerprints the business has already stored. */
  existing(businessId: string, fingerprints: string[]): Promise<Set<string>>;
  /**
   * Stores an upload and the lines whose fingerprint is new to the business, in one transaction. A line
   * stored meanwhile by another upload is skipped, never stored twice (unique business + fingerprint).
   */
  save(businessId: string, uploadedById: string, fileName: string, lines: BankLine[]): Promise<SavedImport>;
  listImports(businessId: string): Promise<BankImportSummary[]>;
  listTransactions(businessId: string, query: BankTransactionsQuery): Promise<BankTransactionRecord[]>;
  /** Money received that is not matched to an invoice yet, newest first. */
  listUnmatched(businessId: string): Promise<BankTransactionRecord[]>;
  /**
   * Confirms that a line of money received pays an invoice: records a bank transfer payment for the line's
   * date, amount and reference, if `check` allows it, and links it to the line. The line and the invoice are
   * locked meanwhile, so a line is never matched twice and the balance never goes below zero.
   */
  match(
    businessId: string,
    transactionId: string,
    invoiceId: string,
    recordedById: string,
    check: (invoice: Invoice, line: BankTransactionRecord) => PaymentProblem | null,
  ): Promise<MatchResult>;
  /** Undoes a match by deleting its payment; the invoice's balance goes back up. */
  unmatch(businessId: string, transactionId: string): Promise<UnmatchResult>;
}

export type MatchResult =
  | { status: 'matched'; paymentId: string }
  | { status: 'not_found' }
  | { status: 'invoice_not_found' }
  | { status: 'already_matched' }
  | { status: 'money_out' }
  | { status: 'refused'; problem: PaymentProblem };

export type UnmatchResult =
  { status: 'unmatched'; invoiceId: string } | { status: 'not_found' } | { status: 'not_matched' };

export const BANK_STORE = Symbol('BANK_STORE');

/** At most this many transactions are listed at once. */
export const BANK_LIST_LIMIT = 1000;

const importSelect = {
  id: true,
  fileName: true,
  lineCount: true,
  duplicateCount: true,
  createdAt: true,
  uploadedBy: { select: { name: true } },
} as const;

function toSummary(row: {
  id: string;
  fileName: string;
  lineCount: number;
  duplicateCount: number;
  createdAt: Date;
  uploadedBy: { name: string } | null;
}): BankImportSummary {
  return {
    id: row.id,
    fileName: row.fileName,
    lineCount: row.lineCount,
    duplicateCount: row.duplicateCount,
    uploadedBy: row.uploadedBy?.name ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const transactionSelect = {
  id: true,
  importId: true,
  date: true,
  description: true,
  reference: true,
  amount: true,
  payment: { select: { id: true, invoiceId: true, invoice: { select: { number: true } } } },
} as const;

function toRecord(r: {
  id: string;
  importId: string;
  date: Date;
  description: string;
  reference: string | null;
  amount: number;
  payment: { id: string; invoiceId: string; invoice: { number: string } } | null;
}): BankTransactionRecord {
  return {
    id: r.id,
    importId: r.importId,
    date: toISODate(r.date),
    description: r.description,
    reference: r.reference,
    amount: r.amount,
    match: r.payment
      ? { paymentId: r.payment.id, invoiceId: r.payment.invoiceId, invoiceNumber: r.payment.invoice.number }
      : null,
  };
}

/** Reads and writes bank statements in PostgreSQL. */
export class PrismaBankStore implements BankStore {
  constructor(private readonly prisma: PrismaClient) {}

  async existing(businessId: string, fingerprints: string[]): Promise<Set<string>> {
    const rows = await this.prisma.bankTransaction.findMany({
      where: { businessId, fingerprint: { in: fingerprints } },
      select: { fingerprint: true },
    });
    return new Set(rows.map((r) => r.fingerprint));
  }

  save(businessId: string, uploadedById: string, fileName: string, lines: BankLine[]): Promise<SavedImport> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.bankTransaction.findMany({
        where: { businessId, fingerprint: { in: lines.map((l) => l.fingerprint) } },
        select: { fingerprint: true },
      });
      const known = new Set(before.map((r) => r.fingerprint));
      const fresh = lines.filter((l) => !known.has(l.fingerprint));
      const created = await tx.bankImport.create({
        data: { businessId, uploadedById, fileName, lineCount: 0, duplicateCount: 0 },
        select: { id: true },
      });
      const { count } = await tx.bankTransaction.createMany({
        data: fresh.map((l) => ({
          businessId,
          importId: created.id,
          date: fromISODate(l.date),
          description: l.description,
          reference: l.reference,
          amount: l.amount,
          fingerprint: l.fingerprint,
        })),
        skipDuplicates: true,
      });
      const saved = await tx.bankImport.update({
        where: { id: created.id },
        data: { lineCount: count, duplicateCount: lines.length - count },
        select: importSelect,
      });
      const stored =
        count === fresh.length
          ? fresh.map((l) => l.fingerprint)
          : (await tx.bankTransaction.findMany({ where: { importId: created.id }, select: { fingerprint: true } })).map(
              (r) => r.fingerprint,
            );
      return { import: toSummary(saved), stored: new Set(stored) };
    });
  }

  async listImports(businessId: string): Promise<BankImportSummary[]> {
    const rows = await this.prisma.bankImport.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: importSelect,
    });
    return rows.map(toSummary);
  }

  async listTransactions(businessId: string, query: BankTransactionsQuery): Promise<BankTransactionRecord[]> {
    const rows = await this.prisma.bankTransaction.findMany({
      where: {
        businessId,
        date: {
          ...(query.from ? { gte: fromISODate(query.from) } : {}),
          ...(query.to ? { lte: fromISODate(query.to) } : {}),
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: BANK_LIST_LIMIT,
      select: transactionSelect,
    });
    return rows.map(toRecord);
  }

  async listUnmatched(businessId: string): Promise<BankTransactionRecord[]> {
    const rows = await this.prisma.bankTransaction.findMany({
      where: { businessId, paymentId: null, amount: { gt: 0 } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: BANK_LIST_LIMIT,
      select: transactionSelect,
    });
    return rows.map(toRecord);
  }

  match(
    businessId: string,
    transactionId: string,
    invoiceId: string,
    recordedById: string,
    check: (invoice: Invoice, line: BankTransactionRecord) => PaymentProblem | null,
  ): Promise<MatchResult> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the line first, then the invoice (the same order every time), until the transaction ends.
      const lockedLine = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "BankTransaction" WHERE "id" = ${transactionId} AND "businessId" = ${businessId} FOR UPDATE`;
      if (lockedLine.length === 0) return { status: 'not_found' as const };
      const line = toRecord(
        await tx.bankTransaction.findUniqueOrThrow({ where: { id: transactionId }, select: transactionSelect }),
      );
      if (line.match) return { status: 'already_matched' as const };
      if (line.amount <= 0) return { status: 'money_out' as const };
      const lockedInvoice = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} AND "businessId" = ${businessId} FOR UPDATE`;
      if (lockedInvoice.length === 0) return { status: 'invoice_not_found' as const };
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceDetails });
      const problem = check(toCoreInvoice(invoice), line);
      if (problem) return { status: 'refused' as const, problem };
      const payment = await tx.payment.create({
        data: {
          invoiceId,
          date: fromISODate(line.date),
          amount: line.amount,
          method: 'bank_transfer',
          reference: line.reference?.slice(0, 100) ?? null,
          notes: `Bank statement: ${line.description}`.slice(0, 500),
          recordedById,
        },
        select: { id: true },
      });
      await tx.bankTransaction.update({ where: { id: transactionId }, data: { paymentId: payment.id } });
      return { status: 'matched' as const, paymentId: payment.id };
    });
  }

  async unmatch(businessId: string, transactionId: string): Promise<UnmatchResult> {
    const line = await this.prisma.bankTransaction.findFirst({
      where: { id: transactionId, businessId },
      select: { payment: { select: { id: true, invoiceId: true } } },
    });
    if (!line) return { status: 'not_found' };
    if (!line.payment) return { status: 'not_matched' };
    // The foreign key clears the line's paymentId when the payment goes.
    const { count } = await this.prisma.payment.deleteMany({ where: { id: line.payment.id } });
    return count > 0 ? { status: 'unmatched', invoiceId: line.payment.invoiceId } : { status: 'not_matched' };
  }
}
