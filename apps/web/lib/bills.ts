import {
  fieldErrors,
  MAX_BILL_FILE_BYTES,
  PDF_MEDIA_TYPES,
  rupeesToPaise,
  saveBillSchema,
  type BillDetail,
  type BillField,
  type SaveBillInput,
} from '@invoicedesk/shared';
import type { Parsed } from './forms';

/**
 * The bill upload and review forms: file checks before sending, typed rupees to paise, and back. No React
 * here, so the rules can be tested on their own. The API checks everything again.
 */

export const MAX_BILL_FILE_MB = MAX_BILL_FILE_BYTES / (1024 * 1024);

/** What is wrong with a chosen file, or null when it can be sent. The API also checks the bytes. */
export function pdfFileProblem(file: { name: string; size: number; type: string } | null | undefined): string | null {
  if (!file || (file.size === 0 && !file.name)) return 'Choose a PDF file to upload.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_BILL_FILE_BYTES) return `The file is larger than ${MAX_BILL_FILE_MB} MB. Upload a smaller PDF.`;
  const typeOk = (PDF_MEDIA_TYPES as readonly string[]).includes(file.type.toLowerCase());
  if (!typeOk && !/\.pdf$/i.test(file.name)) return 'Only PDF files can be uploaded.';
  return null;
}

export const BILL_FORM_FIELDS = [
  'vendorName',
  'vendorGstin',
  'billNumber',
  'billDate',
  'taxable',
  'cgst',
  'sgst',
  'igst',
  'total',
  'notes',
] as const;
export type BillFormValues = Record<(typeof BILL_FORM_FIELDS)[number], string>;

const AMOUNT_FIELDS = ['taxable', 'cgst', 'sgst', 'igst', 'total'] as const;

export const BILL_FIELD_LABELS: Record<BillField | 'notes', string> = {
  vendorName: 'Vendor name',
  vendorGstin: 'Vendor GSTIN (optional)',
  billNumber: 'Bill number',
  billDate: 'Bill date',
  taxable: 'Taxable value (₹)',
  cgst: 'CGST (₹)',
  sgst: 'SGST (₹)',
  igst: 'IGST (₹)',
  total: 'Total (₹)',
  notes: 'Notes (optional)',
};

export function billFormValues(form: FormData): BillFormValues {
  return Object.fromEntries(
    BILL_FORM_FIELDS.map((name) => {
      const value = form.get(name);
      return [name, typeof value === 'string' ? value : ''];
    }),
  ) as BillFormValues;
}

const rupees = (paise: number | null) => (paise === null ? '' : (paise / 100).toFixed(2));

/** A bill as form values: what was saved, or what extraction found. Missing values stay empty. */
export function billToFormValues(bill: BillDetail): BillFormValues {
  return {
    vendorName: bill.vendorName ?? '',
    vendorGstin: bill.vendorGstin ?? '',
    billNumber: bill.billNumber ?? '',
    billDate: bill.billDate ?? '',
    taxable: rupees(bill.taxable),
    cgst: rupees(bill.cgst),
    sgst: rupees(bill.sgst),
    igst: rupees(bill.igst),
    total: rupees(bill.total),
    notes: bill.notes ?? '',
  };
}

/**
 * Typed values to the API's request. Empty GST fields count as zero; an empty taxable value is worked out
 * from the total when there is no GST, otherwise it must be entered.
 */
export function parseBillForm(values: BillFormValues): Parsed<SaveBillInput> {
  const errors: Record<string, string> = {};
  const amounts: Partial<Record<(typeof AMOUNT_FIELDS)[number], number>> = {};
  for (const name of AMOUNT_FIELDS) {
    const text = values[name].trim();
    if (text === '') continue;
    try {
      amounts[name] = rupeesToPaise(text);
    } catch {
      errors[name] = 'Enter an amount in rupees, like 1,250.50';
    }
  }
  const tax = (amounts.cgst ?? 0) + (amounts.sgst ?? 0) + (amounts.igst ?? 0);
  const taxable = amounts.taxable ?? (tax === 0 ? amounts.total : undefined);
  const parsed = saveBillSchema.safeParse({
    vendorName: values.vendorName,
    vendorGstin: values.vendorGstin,
    billNumber: values.billNumber,
    billDate: values.billDate,
    taxable,
    cgst: amounts.cgst ?? 0,
    sgst: amounts.sgst ?? 0,
    igst: amounts.igst ?? 0,
    total: amounts.total,
    notes: values.notes,
  });
  if (!parsed.success) return { ok: false, errors: { ...fieldErrors(parsed.error), ...errors } };
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: parsed.data };
}
