import { describe, expect, it } from 'vitest';
import {
  amountsIn,
  extractBillFields,
  fieldErrors,
  listBillsQuerySchema,
  looksLikePdf,
  parseBillDate,
  safePdfFileName,
  saveBillSchema,
} from '../src';

const OWN_GSTIN = '27BBBBB1111B1Z5';

const intraStateBill = `
  Sharma Paper Mart
  Shop 4, Market Road, Pune
  GSTIN: 27AAAAA0000A1Z5
  TAX INVOICE
  Invoice No: SPM/24-25/0142        Date: 05/12/2026
  Bill to: Print N Sign Studio (demo)   GSTIN: ${OWN_GSTIN}
  Due date: 20/12/2026
  A4 paper, 70 gsm   20   500.00   10,000.00
  Taxable value                      Rs. 10,000.00
  CGST @ 9%                               900.00
  SGST @ 9%                               900.00
  Grand Total                        Rs. 11,800.00
`;

describe('extractBillFields', () => {
  it('reads an intra-state bill with CGST and SGST', () => {
    const result = extractBillFields(intraStateBill, { ownGstin: OWN_GSTIN });
    expect(result.fields).toEqual({
      vendorName: 'Sharma Paper Mart',
      vendorGstin: '27AAAAA0000A1Z5',
      billNumber: 'SPM/24-25/0142',
      billDate: '2026-12-05',
      taxable: 1_000_000,
      cgst: 90_000,
      sgst: 90_000,
      igst: null,
      total: 1_180_000,
    });
    expect(result.missing).toEqual([]);
    expect(result.warnings).toEqual(['The vendor name was guessed from the first line of the bill.']);
  });

  it('reads an inter-state bill with IGST, lakh grouping and a labelled vendor', () => {
    const text = [
      'Original for recipient',
      'Sold by: Ganesh Inks Pvt Ltd',
      'GSTIN 06CCCCC2222C1Z5',
      'Bill # GI-2041',
      'Invoice Date 3 Nov 2026',
      'Sub Total ₹ 1,00,000.00',
      'IGST 18% ₹ 18,000.00',
      'Amount Payable ₹ 1,18,000',
    ].join('\n');
    const { fields, missing, warnings } = extractBillFields(text, { ownGstin: OWN_GSTIN });
    expect(fields).toMatchObject({
      vendorName: 'Ganesh Inks Pvt Ltd',
      vendorGstin: '06CCCCC2222C1Z5',
      billNumber: 'GI-2041',
      billDate: '2026-11-03',
      taxable: 10_000_000,
      igst: 1_800_000,
      cgst: null,
      sgst: null,
      total: 11_800_000,
    });
    expect(missing).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('reports a scanned PDF (no text) with every required field missing', () => {
    const result = extractBillFields('  \n \n');
    expect(result.textLength).toBe(0);
    expect(result.missing).toEqual(['vendorName', 'billNumber', 'billDate', 'total']);
    expect(result.warnings[0]).toMatch(/scanned image/);
  });

  it('lists the fields it could not find', () => {
    const result = extractBillFields('Thank you for your business!\nPayment within 15 days.');
    expect(result.fields.billNumber).toBeNull();
    expect(result.fields.total).toBeNull();
    expect(result.missing).toEqual(['billNumber', 'billDate', 'total']);
  });

  it('never takes the due date or the business’s own GSTIN', () => {
    const text = `Kumar Electricals\nGSTIN ${OWN_GSTIN}\nDue Date: 30/12/2026\nInvoice No 77\nTotal 590.00`;
    const { fields, warnings } = extractBillFields(text, { ownGstin: OWN_GSTIN });
    expect(fields.vendorGstin).toBeNull();
    expect(fields.billDate).toBeNull();
    expect(fields.billNumber).toBe('77');
    expect(fields.total).toBe(59_000);
    expect(warnings).not.toContain('The bill date was taken from the first date on the bill.');
  });

  it('warns when the amounts do not add up or both kinds of GST appear', () => {
    const text =
      'Vendor: A1 Stationers\nInvoice No 9\nDate 2026-12-01\nTaxable value 1000\nCGST 90\nSGST 90\nIGST 180\nGrand total 1500';
    const { warnings } = extractBillFields(text);
    expect(warnings).toContain('Both IGST and CGST/SGST were found; a bill has one or the other.');
    expect(warnings).toContain('The taxable value and GST do not add up to the total; check the amounts.');
  });

  it('does not read "Total GST" or "Sub total" as the bill total', () => {
    const text = 'Vendor: B Traders\nBill No: B-1\nDate: 01-12-26\nSub total 200.00\nTotal GST 36.00\nTotal 236.00';
    expect(extractBillFields(text).fields).toMatchObject({ taxable: 20_000, total: 23_600, billDate: '2026-12-01' });
  });
});

describe('amountsIn and parseBillDate', () => {
  it('reads Indian and plain amounts and skips percentages', () => {
    expect(amountsIn('CGST @ 9% on 10,000.00 900.00')).toEqual([1_000_000, 90_000]);
    expect(amountsIn('₹ 1,18,000.5 and 42')).toEqual([11_800_050, 4_200]);
    expect(amountsIn('18 % rate')).toEqual([]);
  });

  it('reads day-first, month-name and ISO dates and refuses impossible ones', () => {
    expect(parseBillDate('Dated 05.12.2026')).toBe('2026-12-05');
    expect(parseBillDate('on 1st Sept, 2026')).toBe('2026-09-01');
    expect(parseBillDate('2026-02-28')).toBe('2026-02-28');
    expect(parseBillDate('31/02/2026')).toBeNull();
    expect(parseBillDate('no date here')).toBeNull();
  });
});

describe('upload checks', () => {
  it('recognises PDF bytes, whatever the file claims to be', () => {
    expect(looksLikePdf(new TextEncoder().encode('%PDF-1.7\n...'))).toBe(true);
    expect(looksLikePdf(new TextEncoder().encode('<html>%PDF-'))).toBe(false);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
  });

  it('makes file names safe to store and to send back', () => {
    expect(safePdfFileName('C:\\Users\\me\\Bill "Nov".PDF')).toBe('Bill Nov.pdf');
    expect(safePdfFileName('../../etc/passwd')).toBe('passwd.pdf');
    expect(safePdfFileName('बिल.pdf')).toBe('bill.pdf');
    expect(safePdfFileName(undefined)).toBe('bill.pdf');
  });
});

describe('saveBillSchema', () => {
  const valid = {
    vendorName: ' Sharma Paper Mart ',
    vendorGstin: '27aaaaa0000a1z5',
    billNumber: 'spm/24-25/0142',
    billDate: '2026-12-05',
    taxable: 1_000_000,
    cgst: 90_000,
    sgst: 90_000,
    total: 1_180_000,
  };

  it('normalises a valid bill', () => {
    expect(saveBillSchema.parse(valid)).toMatchObject({
      vendorName: 'Sharma Paper Mart',
      vendorGstin: '27AAAAA0000A1Z5',
      billNumber: 'SPM/24-25/0142',
      igst: 0,
    });
  });

  it('allows rounding the total by up to one rupee', () => {
    expect(saveBillSchema.safeParse({ ...valid, total: 1_180_100 }).success).toBe(true);
    const off = saveBillSchema.safeParse({ ...valid, total: 1_180_101 });
    expect(off.success).toBe(false);
    if (!off.success) expect(fieldErrors(off.error)).toHaveProperty('total');
  });

  it('refuses mixed GST, unequal CGST/SGST, missing fields and unknown fields', () => {
    const mixed = saveBillSchema.safeParse({ ...valid, igst: 180_000, total: 1_360_000 });
    expect(mixed.success || fieldErrors(mixed.error)).toHaveProperty('igst');
    const unequal = saveBillSchema.safeParse({ ...valid, sgst: 80_000, total: 1_170_000 });
    expect(unequal.success || fieldErrors(unequal.error)).toHaveProperty('sgst');
    const empty = saveBillSchema.safeParse({ taxable: 0 });
    expect(empty.success || Object.keys(fieldErrors(empty.error)).sort()).toEqual([
      'billDate',
      'billNumber',
      'total',
      'vendorName',
    ]);
    expect(saveBillSchema.safeParse({ ...valid, status: 'saved' }).success).toBe(false);
  });

  it('parses list queries', () => {
    expect(listBillsQuerySchema.parse({ status: '', page: '2' })).toEqual({ page: 2, pageSize: 20 });
    expect(listBillsQuerySchema.safeParse({ status: 'paid' }).success).toBe(false);
  });
});
