import { fromISODate, toISODate, type PrismaClient } from '@invoicedesk/db';
import type { BankImportSummary, BankLine, BankTransactionRecord, BankTransactionsQuery } from '@invoicedesk/shared';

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
}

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
    });
    return rows.map((r) => ({
      id: r.id,
      importId: r.importId,
      date: toISODate(r.date),
      description: r.description,
      reference: r.reference,
      amount: r.amount,
    }));
  }
}
