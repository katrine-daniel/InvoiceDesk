import { z } from 'zod';
import { isValidISODate } from './dates';
import { rupeesToPaise } from './money';
import type { ISODate, Paise } from './types';

/** Largest bank statement CSV accepted, in bytes. */
export const MAX_BANK_CSV_BYTES = 2 * 1024 * 1024;
/** Most transaction rows one statement may hold. */
export const MAX_BANK_CSV_ROWS = 5000;

/** One transaction read from a bank statement. `amount` is signed: money in is positive, money out negative. */
export interface BankLine {
  /** 1-based line number in the file (the header is line 1 when it is the first line). */
  row: number;
  date: ISODate;
  description: string;
  reference: string | null;
  amount: Paise;
  /**
   * Identifies the transaction across uploads: date, amount, reference and description, plus how many
   * identical lines came before it in the same file. Uploading the same statement twice gives the same
   * fingerprints, while two genuine identical payments on one day stay two lines.
   */
  fingerprint: string;
}

export interface BankRowError {
  row: number;
  message: string;
}

export interface ParsedBankStatement {
  lines: BankLine[];
  errors: BankRowError[];
  /** Rows of the file that are exact repeats of an earlier row (kept as separate transactions). */
  repeatedRows: number[];
}

/** Splits CSV text into rows of cells (RFC 4180: quoted cells, doubled quotes, CRLF or LF, a leading BOM). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

type Column = 'date' | 'description' | 'reference' | 'credit' | 'debit' | 'amount' | 'type';

/** Header names used by Indian banks' statement exports, lower-cased with punctuation removed. */
const HEADER_ALIASES: Record<Column, string[]> = {
  date: ['date', 'txn date', 'transaction date', 'tran date', 'value date', 'posting date'],
  description: ['description', 'narration', 'particulars', 'remarks', 'details', 'transaction details'],
  reference: [
    'reference',
    'ref',
    'ref no',
    'reference no',
    'reference number',
    'chq ref no',
    'chqref no',
    'cheque no',
    'chq no',
    'utr',
    'utr no',
  ],
  credit: ['credit', 'credit amount', 'cr', 'deposit', 'deposits', 'deposit amt', 'deposit amount'],
  debit: ['debit', 'debit amount', 'dr', 'withdrawal', 'withdrawals', 'withdrawal amt', 'withdrawal amount'],
  amount: ['amount', 'transaction amount', 'txn amount'],
  type: ['type', 'cr dr', 'crdr', 'dr cr', 'drcr', 'transaction type'],
};

const normalizeHeader = (cell: string) =>
  cell
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function findColumns(header: string[]): Partial<Record<Column, number>> | null {
  const columns: Partial<Record<Column, number>> = {};
  header.forEach((cell, index) => {
    const name = normalizeHeader(cell);
    for (const [column, aliases] of Object.entries(HEADER_ALIASES) as [Column, string[]][]) {
      // The first matching column wins: "Txn Date" is used over a later "Value Date".
      if (columns[column] === undefined && aliases.includes(name)) columns[column] = index;
    }
  });
  const hasAmount = columns.amount !== undefined || columns.credit !== undefined || columns.debit !== undefined;
  return columns.date !== undefined && columns.description !== undefined && hasAmount ? columns : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Reads the date formats of Indian bank exports: 2026-12-05, 05/12/2026, 05-12-2026, 05.12.26, 05-Dec-2026,
 * 05 Dec 2026. Day comes before month. Returns null for anything else or an impossible date.
 */
export function parseBankDate(text: string): ISODate | null {
  const value = text.trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  let y: string, m: string, d: string;
  if (match) [, y, m, d] = match as unknown as [string, string, string, string];
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value))) {
    [, d, m, y] = match as unknown as [string, string, string, string];
  } else if ((match = /^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s-](\d{2}|\d{4})$/.exec(value))) {
    const month = MONTHS.indexOf(match[2]!.toLowerCase());
    if (month < 0) return null;
    [d, m, y] = [match[1]!, String(month + 1), match[3]!];
  } else return null;
  if (y.length === 2) y = `20${y}`;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isValidISODate(iso) ? iso : null;
}

/**
 * Reads an amount cell: "1,25,000.50", "₹ 99", "-500", "(500.00)", "500 CR", "500 Dr". Returns signed paise,
 * 0 for an empty cell, or null when the text is not an amount.
 */
export function parseBankAmount(text: string): Paise | null {
  let value = text.trim().replace(/^INR\s*/i, '');
  if (value === '' || value === '-') return 0;
  let sign = 1;
  const suffix = /\s*(cr|dr)\.?$/i.exec(value);
  if (suffix) {
    if (suffix[1]!.toLowerCase() === 'dr') sign = -1;
    value = value.slice(0, suffix.index);
  }
  if (/^\(.*\)$/.test(value)) {
    sign = -sign;
    value = value.slice(1, -1);
  }
  if (value.startsWith('-')) {
    sign = -sign;
    value = value.slice(1);
  } else if (value.startsWith('+')) value = value.slice(1);
  try {
    return sign * rupeesToPaise(value);
  } catch {
    return null;
  }
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

function cellOf(cells: string[], index: number | undefined): string {
  return index === undefined ? '' : collapse(cells[index] ?? '');
}

/**
 * Reads a bank statement CSV. The header row is found among the first 20 rows (exports often start with
 * account details); it needs a date column, a description column and either an amount column or
 * credit/debit columns. Rows after the header that are empty or have no date (totals, footers) are skipped;
 * rows with a date but a bad amount are reported as errors.
 */
export function parseBankStatement(text: string): ParsedBankStatement {
  const rows = parseCsv(text);
  const headerIndex = rows.slice(0, 20).findIndex((cells) => findColumns(cells) !== null);
  if (headerIndex < 0) {
    return {
      lines: [],
      errors: [
        {
          row: 1,
          message:
            'No header row found: the file needs Date, Description (or Narration) and Amount or Credit/Debit columns.',
        },
      ],
      repeatedRows: [],
    };
  }
  const columns = findColumns(rows[headerIndex]!)!;
  const lines: BankLine[] = [];
  const errors: BankRowError[] = [];
  const repeatedRows: number[] = [];
  const seen = new Map<string, number>();

  rows.slice(headerIndex + 1).forEach((cells, offset) => {
    const row = headerIndex + offset + 2;
    if (cells.every((cell) => cell.trim() === '')) return;
    const dateText = cellOf(cells, columns.date);
    const date = parseBankDate(dateText);
    if (!date) {
      // Footer lines ("Closing balance", "Total") have no date: skip them; a mangled date is an error.
      if (/\d/.test(dateText)) errors.push({ row, message: `Unreadable date "${dateText}".` });
      return;
    }
    let amount: Paise | null;
    if (columns.amount !== undefined) {
      amount = parseBankAmount(cellOf(cells, columns.amount));
      const type = cellOf(cells, columns.type).toLowerCase();
      if (amount !== null && /^(dr|debit|d|withdrawal)$/.test(type)) amount = -Math.abs(amount);
    } else {
      const credit = parseBankAmount(cellOf(cells, columns.credit));
      const debit = parseBankAmount(cellOf(cells, columns.debit));
      amount = credit === null || debit === null ? null : Math.abs(credit) - Math.abs(debit);
      if (credit && debit) {
        errors.push({ row, message: 'Both credit and debit are filled in.' });
        return;
      }
    }
    if (amount === null) {
      errors.push({ row, message: 'Unreadable amount.' });
      return;
    }
    if (amount === 0) {
      errors.push({ row, message: 'The amount is zero or missing.' });
      return;
    }
    const description = cellOf(cells, columns.description);
    if (!description) {
      errors.push({ row, message: 'The description is empty.' });
      return;
    }
    const reference = cellOf(cells, columns.reference) || null;
    const key = [date, amount, (reference ?? '').toLowerCase(), description.toLowerCase()].join('|');
    const count = seen.get(key) ?? 0;
    if (count > 0) repeatedRows.push(row);
    seen.set(key, count + 1);
    lines.push({ row, date, description, reference, amount, fingerprint: `${key}#${count + 1}` });
  });

  if (lines.length > MAX_BANK_CSV_ROWS) {
    return {
      lines: [],
      errors: [{ row: 1, message: `Too many transactions: at most ${MAX_BANK_CSV_ROWS} per file.` }],
      repeatedRows: [],
    };
  }
  if (lines.length === 0 && errors.length === 0) {
    errors.push({ row: headerIndex + 1, message: 'The file has no transactions.' });
  }
  return { lines, errors, repeatedRows };
}

/** A stored bank statement upload. */
export interface BankImportSummary {
  id: string;
  fileName: string;
  lineCount: number;
  duplicateCount: number;
  uploadedBy: string | null;
  createdAt: string;
}

/** A stored bank statement line. */
export interface BankTransactionRecord {
  id: string;
  importId: string;
  date: ISODate;
  description: string;
  reference: string | null;
  amount: Paise;
  /** The invoice payment this line was confirmed as, or null while it is unmatched. */
  match: BankLineMatch | null;
}

export interface BankLineMatch {
  paymentId: string;
  invoiceId: string;
  invoiceNumber: string;
}

/** GET /bank/transactions: an optional `from`/`to` date range. */
export const bankTransactionsQuerySchema = z
  .object({
    from: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
    to: z.string().refine(isValidISODate, 'Write the date as YYYY-MM-DD').optional(),
  })
  .strict()
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must not be after to', path: ['from'] });

export type BankTransactionsQuery = z.infer<typeof bankTransactionsQuerySchema>;
