import {
  MAX_BANK_CSV_BYTES,
  parseBankStatement,
  type AuthUser,
  type BankImportSummary,
  type BankLine,
  type BankRowError,
  type BankTransactionRecord,
  type BankTransactionsQuery,
} from '@invoicedesk/shared';
import {
  BadRequestException,
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { BANK_STORE, type BankStore } from './bank-store';

export interface UploadedCsv {
  originalname?: string;
  size: number;
  buffer: Buffer;
}

export interface PreviewLine extends BankLine {
  /** True when an earlier upload already stored this transaction: it will be skipped. */
  duplicate: boolean;
}

export interface BankPreview {
  fileName: string;
  lines: PreviewLine[];
  /** Rows that repeat an earlier row of the same file exactly (kept, but worth a look). */
  repeatedRows: number[];
  summary: { lines: number; new: number; duplicates: number; moneyIn: number; moneyOut: number };
}

export interface BankImportResult extends BankPreview {
  import: BankImportSummary;
}

const MAX_MB = MAX_BANK_CSV_BYTES / (1024 * 1024);
export const csvTooLarge = () => new PayloadTooLargeException(`The file is larger than ${MAX_MB} MB.`);

const fileProblem = (message: string) =>
  new BadRequestException({ statusCode: 400, message, errors: { file: message } });

/** Bank statement CSV uploads: read and check the file, flag lines already stored, then store the new ones. */
@Injectable()
export class BankService {
  constructor(@Inject(BANK_STORE) private readonly store: BankStore) {}

  /** Reads the file and marks duplicates without storing anything. */
  async preview(businessId: string, file: UploadedCsv | undefined): Promise<BankPreview> {
    const { fileName, parsed } = this.read(file);
    const existing = await this.store.existing(
      businessId,
      parsed.lines.map((l) => l.fingerprint),
    );
    return this.describe(fileName, parsed.lines, parsed.repeatedRows, existing);
  }

  /** Stores the file's new lines. A file with any invalid row is refused as a whole. */
  async import(user: AuthUser, file: UploadedCsv | undefined): Promise<BankImportResult> {
    const { fileName, parsed } = this.read(file);
    const saved = await this.store.save(user.businessId, user.id, fileName, parsed.lines);
    const duplicates = new Set(parsed.lines.filter((l) => !saved.stored.has(l.fingerprint)).map((l) => l.fingerprint));
    return { ...this.describe(fileName, parsed.lines, parsed.repeatedRows, duplicates), import: saved.import };
  }

  listImports(businessId: string): Promise<BankImportSummary[]> {
    return this.store.listImports(businessId);
  }

  listTransactions(businessId: string, query: BankTransactionsQuery): Promise<BankTransactionRecord[]> {
    return this.store.listTransactions(businessId, query);
  }

  private read(file: UploadedCsv | undefined) {
    if (!file) throw fileProblem('Choose a CSV file to upload');
    if (file.size === 0 || file.buffer.length === 0) throw fileProblem('The file is empty');
    if (file.size > MAX_BANK_CSV_BYTES || file.buffer.length > MAX_BANK_CSV_BYTES) throw csvTooLarge();
    const text = file.buffer.toString('utf8');
    // Excel workbooks, PDFs and other binary files contain NUL bytes; CSV text never does.
    if (text.includes('\u0000')) {
      throw new UnsupportedMediaTypeException('Only CSV files can be uploaded: export the statement as CSV');
    }
    const parsed = parseBankStatement(text);
    if (parsed.errors.length > 0) {
      const errors: BankRowError[] = parsed.errors.slice(0, 50);
      throw new BadRequestException({
        statusCode: 400,
        message: `The file has ${parsed.errors.length} invalid row(s); nothing was imported`,
        rows: errors,
      });
    }
    const fileName = (file.originalname ?? '').trim().slice(0, 200) || 'statement.csv';
    return { fileName, parsed };
  }

  private describe(fileName: string, lines: BankLine[], repeatedRows: number[], duplicates: Set<string>): BankPreview {
    const marked = lines.map((l) => ({ ...l, duplicate: duplicates.has(l.fingerprint) }));
    const fresh = marked.filter((l) => !l.duplicate);
    return {
      fileName,
      lines: marked,
      repeatedRows,
      summary: {
        lines: marked.length,
        new: fresh.length,
        duplicates: marked.length - fresh.length,
        moneyIn: fresh.filter((l) => l.amount > 0).reduce((sum, l) => sum + l.amount, 0),
        moneyOut: fresh.filter((l) => l.amount < 0).reduce((sum, l) => sum - l.amount, 0),
      },
    };
  }
}
