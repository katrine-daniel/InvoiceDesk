import {
  balanceDue,
  checkPayment,
  MAX_BANK_CSV_BYTES,
  parseBankStatement,
  suggestMatches,
  type AuthUser,
  type BankImportSummary,
  type BankLine,
  type BankRowError,
  type BankTransactionRecord,
  type BankTransactionsQuery,
  type ConfirmMatchInput,
  type InvoicePayments,
  type ISODate,
  type OpenInvoice,
  type UnmatchedBankLine,
} from '@invoicedesk/shared';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { INVOICE_STORE, type InvoiceStore } from '../invoices/invoice-store';
import { PaymentsService } from '../payments/payments.service';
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
  constructor(
    @Inject(BANK_STORE) private readonly store: BankStore,
    @Inject(INVOICE_STORE) private readonly invoices: InvoiceStore,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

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

  /** Unmatched money received, each line with the open invoices it most likely pays. */
  async unmatched(businessId: string): Promise<UnmatchedBankLine[]> {
    const [lines, invoices] = await Promise.all([
      this.store.listUnmatched(businessId),
      this.invoices.listInvoices(businessId),
    ]);
    const open: OpenInvoice[] = invoices
      .filter((i) => i.state === 'sent')
      .map((i) => ({
        id: i.id,
        number: i.number,
        customerName: i.customerName,
        issueDate: i.issueDate,
        dueDate: i.dueDate,
        balanceDue: balanceDue(i),
      }))
      .filter((i) => i.balanceDue > 0);
    return lines.map((line) => ({ ...line, suggestions: suggestMatches(line, open) }));
  }

  /**
   * A person confirms which invoice a line pays: a bank transfer payment is recorded for the line, so the
   * invoice becomes partially paid or paid only now.
   */
  async match(
    user: AuthUser,
    transactionId: string,
    input: ConfirmMatchInput,
    today: ISODate,
  ): Promise<InvoicePayments> {
    const result = await this.store.match(user.businessId, transactionId, input.invoiceId, user.id, (invoice, line) =>
      checkPayment({ ...invoice, balanceDue: balanceDue(invoice) }, line, today),
    );
    switch (result.status) {
      case 'not_found':
        throw new NotFoundException('Bank line not found');
      case 'invoice_not_found':
        throw new NotFoundException('Invoice not found');
      case 'already_matched':
        throw new ConflictException('This bank line is already matched to an invoice');
      case 'money_out':
        throw new BadRequestException('Only money received can be matched to an invoice');
      case 'refused':
        if (result.problem.field === 'invoice') throw new ConflictException(result.problem.message);
        throw new BadRequestException({
          statusCode: 400,
          message: result.problem.message,
          errors: { [result.problem.field]: result.problem.message },
        });
    }
    return this.payments.history(user.businessId, input.invoiceId, today);
  }

  /** Undoes a confirmed match: the payment is removed and the line is unmatched again. */
  async unmatch(businessId: string, transactionId: string, today: ISODate): Promise<InvoicePayments> {
    const result = await this.store.unmatch(businessId, transactionId);
    if (result.status === 'not_found') throw new NotFoundException('Bank line not found');
    if (result.status === 'not_matched') throw new ConflictException('This bank line is not matched to an invoice');
    return this.payments.history(businessId, result.invoiceId, today);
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
