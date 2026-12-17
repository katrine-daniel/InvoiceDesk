import { z } from 'zod';
import { gstinSchema } from './auth';
import { isValidISODate } from './dates';
import { listQueryFields } from './invoicing';
import type { ISODate, Paise } from './types';

/**
 * Purchase bills: PDF invoices received from vendors. The API reads the text of an uploaded PDF, these rules
 * pick out the bill number, vendor, date, GST and amounts, and the user corrects the result before saving.
 * No I/O here, so the extraction can be tested on plain text.
 */

// ---------------------------------------------------------------------------------------------------------
// Upload limits

/** Largest PDF accepted, in bytes (5 MiB). A vendor bill is usually well under 1 MiB. */
export const MAX_BILL_FILE_BYTES = 5 * 1024 * 1024;
/** PDFs with more pages are refused: a bill is a page or two, and every page costs time to read. */
export const MAX_BILL_PAGES = 20;
/** Media types browsers and mail clients use for PDF files. */
export const PDF_MEDIA_TYPES = ['application/pdf', 'application/x-pdf'] as const;

/** A PDF file starts with "%PDF-". The media type and the file name are only claims; the bytes are checked. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const magic = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  return bytes.length >= magic.length && magic.every((b, i) => bytes[i] === b);
}

/** A file name safe to store and to put back in a Content-Disposition header: plain ASCII, ends in .pdf. */
export function safePdfFileName(name: string | undefined): string {
  const base = (name ?? '')
    .split(/[\\/]/)
    .pop()!
    .normalize('NFKD')
    .replace(/[^\w.\- ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.pdf$/i, '')
    .slice(0, 80)
    .trim();
  return `${base || 'bill'}.pdf`;
}

// ---------------------------------------------------------------------------------------------------------
// Extraction

/** The fields read from a bill. Anything not found is null and must be filled in by the user. */
export interface ExtractedBillFields {
  vendorName: string | null;
  vendorGstin: string | null;
  billNumber: string | null;
  billDate: ISODate | null;
  taxable: Paise | null;
  cgst: Paise | null;
  sgst: Paise | null;
  igst: Paise | null;
  total: Paise | null;
}

export type BillField = keyof ExtractedBillFields;

export const BILL_FIELDS: readonly BillField[] = [
  'vendorName',
  'vendorGstin',
  'billNumber',
  'billDate',
  'taxable',
  'cgst',
  'sgst',
  'igst',
  'total',
];

/** What extraction found, which fields are missing, and anything the user should double-check. */
export interface BillExtraction {
  fields: ExtractedBillFields;
  /** Fields a saved bill needs that were not found: vendor name, bill number, date and total. */
  missing: BillField[];
  /** Plain-language notes, for example "The vendor name was guessed from the first line". */
  warnings: string[];
  /** Characters of text found in the PDF. 0 means a scanned image: nothing could be read. */
  textLength: number;
}

const REQUIRED_FIELDS: readonly BillField[] = ['vendorName', 'billNumber', 'billDate', 'total'];

const GSTIN_ONE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/;
const GSTIN_ANYWHERE = new RegExp(GSTIN_ONE.source, 'g');

/** Indian or plain amounts: 1,18,000.00 · 118,000.50 · 11800 · 900.5 */
const AMOUNT = /(?<![\d.,])(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?(?!\d)/g;

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function isoFrom(year: number, month: number, day: number): ISODate | null {
  const y = year < 100 ? 2000 + year : year;
  const iso = `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return y >= 2000 && y <= 2100 && isValidISODate(iso) ? iso : null;
}

/** Day-first dates as Indian bills write them, plus ISO: 05/12/2026, 5-12-26, 05.12.2026, 5 Dec 2026, 2026-12-05. */
const DATE_PATTERNS: { re: RegExp; parse: (m: RegExpExecArray) => ISODate | null }[] = [
  { re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, parse: (m) => isoFrom(+m[1]!, +m[2]!, +m[3]!) },
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/, parse: (m) => isoFrom(+m[3]!, +m[2]!, +m[1]!) },
  {
    re: /\b(\d{1,2})(?:st|nd|rd|th)?[\s/.-]*([A-Za-z]{3,9})[\s/.,-]*(\d{4}|\d{2})\b/,
    parse: (m) => {
      const month = MONTHS[m[2]!.toLowerCase().slice(0, 4)] ?? MONTHS[m[2]!.toLowerCase().slice(0, 3)];
      return month ? isoFrom(+m[3]!, month, +m[1]!) : null;
    },
  },
];

/** The first valid date in a piece of text, with where it was found. */
export function parseBillDate(text: string): ISODate | null {
  let best: { index: number; date: ISODate } | null = null;
  for (const { re, parse } of DATE_PATTERNS) {
    const global = new RegExp(re.source, 'g');
    for (let m = global.exec(text); m; m = global.exec(text)) {
      const date = parse(m);
      if (date && (!best || m.index < best.index)) best = { index: m.index, date };
      if (date) break;
    }
  }
  return best?.date ?? null;
}

/** Amounts in a piece of text, in paise, ignoring percentages such as "@ 9%" or "18 %". */
export function amountsIn(text: string): Paise[] {
  const withoutRates = text.replace(/@?\s*\d+(?:\.\d+)?\s*%/g, ' ');
  const out: Paise[] = [];
  for (const m of withoutRates.matchAll(AMOUNT)) {
    const [whole, fraction = ''] = m[0].replace(/,/g, '').split('.') as [string, string?];
    const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (Number.isSafeInteger(paise)) out.push(paise);
  }
  return out;
}

const TAX_LABELS = /\b(?:CGST|SGST|UTGST|IGST)\b/i;

/**
 * Finds the amount after a label: the text from the label up to the next tax label (or the end of the line),
 * and the last amount in it, so "CGST @ 9% on 10,000.00 900.00" gives 900.00. When the label appears on
 * several lines the last one wins, because totals are at the bottom of a bill.
 */
function amountAfter(lines: readonly string[], label: RegExp, skip?: RegExp): Paise | null {
  let found: Paise | null = null;
  for (const line of lines) {
    if (skip?.test(line)) continue;
    const m = new RegExp(label.source, 'i').exec(line);
    if (!m) continue;
    const rest = line.slice(m.index + m[0].length);
    const next = TAX_LABELS.exec(rest);
    const segment = next ? rest.slice(0, next.index) : rest;
    const amounts = amountsIn(segment);
    if (amounts.length > 0) found = amounts[amounts.length - 1]!;
  }
  return found;
}

const NOT_A_VENDOR =
  /^(?:(?:tax|retail|gst|proforma)?\s*invoice|bill(?: of supply)?|cash memo|receipt|original|duplicate|triplicate|page \d+|estimate)\b/i;
const LABELLED_VENDOR = /^(?:sold by|seller|supplier|vendor|from|billed by|issued by)\s*[:-]\s*(.+)$/i;
const BILL_NUMBER =
  /\b(?:tax\s+)?(?:invoice|bill|inv)\s*(?:no\.?|number|num|#)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/_.-]{0,39})/i;

/** Text with one cleaned line per row (PDF text often has runs of spaces and stray blank lines). */
function linesOf(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[\t ]+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Picks the bill fields out of a PDF's text. `ownGstin` is the uploading business's GSTIN: a bill names
 * both the vendor and the buyer, and the vendor's GSTIN is the one that is not the business's own.
 */
export function extractBillFields(text: string, options: { ownGstin?: string | null } = {}): BillExtraction {
  const lines = linesOf(text);
  const warnings: string[] = [];
  const fields: ExtractedBillFields = {
    vendorName: null,
    vendorGstin: null,
    billNumber: null,
    billDate: null,
    taxable: null,
    cgst: null,
    sgst: null,
    igst: null,
    total: null,
  };
  const textLength = lines.join('').length;

  if (textLength === 0) {
    warnings.push(
      'No text was found in this PDF. It is probably a scanned image; enter the details by hand (reading images is not supported yet).',
    );
    return { fields, missing: [...REQUIRED_FIELDS], warnings, textLength };
  }

  // GSTINs: the first one that is not the business's own is the vendor's.
  const own = options.ownGstin?.toUpperCase() ?? null;
  const gstins = [...new Set(text.toUpperCase().match(GSTIN_ANYWHERE) ?? [])];
  fields.vendorGstin = gstins.find((g) => g !== own) ?? null;
  if (gstins.length > 2) warnings.push('Several GSTINs were found; check that the vendor GSTIN is the right one.');

  // Bill number: "Invoice No: SPM/24-25/0142", "Bill # 2041". It must contain a digit.
  for (const line of lines) {
    const m = BILL_NUMBER.exec(line);
    const value = m?.[1]?.replace(/[.\-/]+$/, '');
    if (value && /\d/.test(value)) {
      fields.billNumber = value.toUpperCase();
      break;
    }
  }

  // Date: a labelled invoice/bill date first (never the due date), otherwise the first date anywhere.
  const dateLine = lines.find((l) => /\b(?:invoice|bill|inv)?\s*date[d]?\b/i.test(l) && !/\bdue\b/i.test(l));
  fields.billDate = (dateLine && parseBillDate(dateLine.replace(BILL_NUMBER, ''))) || null;
  if (!fields.billDate) {
    fields.billDate = parseBillDate(lines.filter((l) => !/\bdue\b/i.test(l)).join('\n'));
    if (fields.billDate) warnings.push('The bill date was taken from the first date on the bill.');
  }

  // Vendor: a labelled name ("Sold by: …"), otherwise the first line that reads like a name.
  for (const line of lines) {
    const m = LABELLED_VENDOR.exec(line);
    if (m?.[1] && /[A-Za-z]/.test(m[1])) {
      fields.vendorName = m[1].replace(GSTIN_ANYWHERE, '').trim().slice(0, 120) || null;
      if (fields.vendorName) break;
    }
  }
  if (!fields.vendorName) {
    const first = lines.find(
      (l) =>
        /[A-Za-z]{2}/.test(l) &&
        !NOT_A_VENDOR.test(l) &&
        !/\b(?:gstin|date|no\.?|number|total|amount|bill to|ship to|buyer)\b/i.test(l) &&
        !GSTIN_ONE.test(l.toUpperCase()),
    );
    if (first) {
      fields.vendorName = first.slice(0, 120);
      warnings.push('The vendor name was guessed from the first line of the bill.');
    }
  }

  // Amounts. "Sub total" and "taxable value" give the value before GST.
  fields.taxable = amountAfter(
    lines,
    /\b(?:total\s+)?taxable\s+(?:value|amount)\b|\bsub[\s-]*total\b|\bassessable value\b/,
  );
  fields.cgst = amountAfter(lines, /\bCGST\b/, /\btotal\s+(?:tax|gst)\b/i);
  fields.sgst = amountAfter(lines, /\b(?:SGST|UTGST)\b/, /\btotal\s+(?:tax|gst)\b/i);
  fields.igst = amountAfter(lines, /\bIGST\b/, /\btotal\s+(?:tax|gst)\b/i);
  fields.total =
    amountAfter(
      lines,
      /\b(?:grand\s+total|invoice\s+total|total\s+invoice\s+(?:value|amount)|net\s+(?:amount|payable)|amount\s+payable|total\s+payable|total\s+amount(?:\s+payable)?)\b/,
    ) ?? amountAfter(lines, /^total\b/, /\b(?:sub|taxable|tax|gst|cgst|sgst|igst|qty|quantity)\b/i);

  // Cross-checks the user should know about. Nothing is "fixed" silently.
  const tax = (fields.cgst ?? 0) + (fields.sgst ?? 0) + (fields.igst ?? 0);
  if (fields.igst && (fields.cgst || fields.sgst)) {
    warnings.push('Both IGST and CGST/SGST were found; a bill has one or the other.');
  }
  if (fields.taxable !== null && fields.total !== null && Math.abs(fields.taxable + tax - fields.total) > 100) {
    warnings.push('The taxable value and GST do not add up to the total; check the amounts.');
  }

  const missing = REQUIRED_FIELDS.filter((f) => fields[f] === null);
  return { fields, missing, warnings, textLength };
}

// ---------------------------------------------------------------------------------------------------------
// Saving and listing

/** A bill is `needs_review` after upload and `saved` once the user has checked and saved it. */
export const BILL_STATUSES = ['needs_review', 'saved'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

/** Totals may differ from taxable + GST by up to one rupee: bills round the total to whole rupees. */
export const BILL_ROUNDING_TOLERANCE: Paise = 100;
const MAX_AMOUNT: Paise = 100_000_000_00; // ₹10 crore

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const amount = (label: string) =>
  z
    .number({ error: `Enter the ${label}` })
    .int(`The ${label} must be whole paise`)
    .min(0, `The ${label} cannot be negative`)
    .max(MAX_AMOUNT, `The ${label} is too large`);

/** PUT /bills/:id: the checked details. Amounts in paise. */
export const saveBillSchema = z
  .object({
    vendorName: z.string().trim().min(1, 'Enter the vendor name').max(120),
    vendorGstin: z.preprocess(emptyToUndefined, gstinSchema.nullable().optional()),
    billNumber: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, 'Enter the bill number')
      .max(40)
      .regex(/^[A-Z0-9][A-Z0-9/_.-]*$/, 'Use letters, digits, "/", "-", "_" or "."'),
    billDate: z.string().refine(isValidISODate, { message: 'Enter the bill date' }),
    taxable: amount('taxable value'),
    cgst: amount('CGST').default(0),
    sgst: amount('SGST').default(0),
    igst: amount('IGST').default(0),
    total: amount('total').min(1, 'Enter the total'),
    notes: z.preprocess(emptyToUndefined, z.string().trim().max(500).nullable().optional()),
  })
  .strict()
  .refine((b) => !(b.igst > 0 && (b.cgst > 0 || b.sgst > 0)), {
    message: 'Use IGST or CGST + SGST, not both',
    path: ['igst'],
  })
  .refine((b) => Math.abs(b.cgst - b.sgst) <= 1, { message: 'CGST and SGST are always equal', path: ['sgst'] })
  .refine((b) => Math.abs(b.taxable + b.cgst + b.sgst + b.igst - b.total) <= BILL_ROUNDING_TOLERANCE, {
    message: 'The total must equal the taxable value plus GST (rounding up to ₹1 is allowed)',
    path: ['total'],
  });
export type SaveBillInput = z.infer<typeof saveBillSchema>;

export const listBillsQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.enum(BILL_STATUSES).optional()),
  ...listQueryFields,
});
export type ListBillsQuery = z.infer<typeof listBillsQuerySchema>;

/** A bill as the API returns it. Fields are null until extracted or entered. */
export interface BillRecord extends ExtractedBillFields {
  id: string;
  status: BillStatus;
  notes: string | null;
  fileName: string;
  fileSize: number;
  pageCount: number;
  uploadedAt: string;
}

/** A bill with what extraction found when it was uploaded, for the review page. */
export interface BillDetail extends BillRecord {
  extraction: BillExtraction;
}
