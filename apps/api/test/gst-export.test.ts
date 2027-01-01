import { buildGstReport, type Invoice } from '@invoicedesk/shared';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { gstReportPdf, gstReportXlsx, rupees } from '../src/reports/gst-export';
import { PdfDocument, textWidth } from '../src/reports/pdf';
import { buildXlsx, columnName } from '../src/reports/xlsx';

describe('report export helpers', () => {
  it('names spreadsheet columns', () => {
    expect([0, 25, 26, 51, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
  });

  it('writes rupees with Indian digit grouping', () => {
    expect(rupees(12_345_678)).toBe('1,23,456.78');
    expect(rupees(-50)).toBe('-0.50');
  });

  it('builds a zip that starts and ends with the right signatures', () => {
    const file = buildXlsx([{ name: 'A/B: <tax>', rows: [{ cells: ['x & y', 1, { paise: 150 }, null] }] }]);
    expect(file.readUInt32LE(0)).toBe(0x04034b50);
    expect(file.readUInt32LE(file.length - 22)).toBe(0x06054b50);
    expect(file.readUInt16LE(file.length - 12)).toBe(6);
  });

  it('writes PDF pages with escaped ASCII text and a valid cross-reference table', () => {
    const doc = new PdfDocument();
    doc.text(40, 800, 'Total (₹) \\ done');
    doc.addPage();
    doc.text(555, 800, '1,000.00', { align: 'right', bold: true });
    const pdf = doc.toBuffer().toString('latin1');
    expect(pdf).toContain('(Total \\(Rs.\\) \\\\ done) Tj');
    expect(pdf).toContain('/Count 2');
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    const offset = Number(/0000000000 65535 f \n(\d{10})/.exec(pdf)![1]);
    expect(pdf.slice(offset, offset + 7)).toBe('1 0 obj');
    expect(textWidth('1,000.00', 10)).toBeCloseTo(38.92, 2);
  });
});

describe('GST report exports with credit notes', () => {
  // A November invoice of ₹1,000 + 18%, with ₹200 (+ ₹36 GST) credited in December.
  const invoice: Invoice = {
    id: 'i1',
    number: 'INV-0009',
    customerName: 'Sharma Traders (demo)',
    issueDate: '2026-11-20',
    dueDate: '2026-12-20',
    supplyType: 'intra_state',
    state: 'sent',
    items: [{ description: 'Board', quantity: 1, unitPrice: 100_000, gstRate: 18 }],
    payments: [],
    credits: [
      { id: 'c1', number: 'CN-0003', date: '2026-12-04', items: [{ description: 'x', amount: 20_000, gstRate: 18 }] },
    ],
  };
  const report = buildGstReport({
    from: '2026-12-01',
    to: '2026-12-31',
    today: '2026-12-15',
    invoices: [invoice],
    bills: [],
  });

  /** Reads one file out of a zip made with deflate. */
  const unzip = (zip: Buffer, name: string): string => {
    for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
      const size = zip.readUInt32LE(at + 18);
      const nameLength = zip.readUInt16LE(at + 26);
      const start = at + 30 + nameLength + zip.readUInt16LE(at + 28);
      if (zip.toString('utf8', at + 30, at + 30 + nameLength) === name)
        return inflateRawSync(zip.subarray(start, start + size)).toString('utf8');
      at = start + size;
    }
    throw new Error(`${name} is not in the zip`);
  };

  it('lists credit notes on their own sheet and takes them off the net tax', () => {
    const zip = gstReportXlsx(report);
    expect(unzip(zip, 'xl/workbook.xml')).toContain('<sheet name="Credit notes"');
    const summary = unzip(zip, 'xl/worksheets/sheet1.xml');
    expect(summary).toContain('Less credit notes (1)');
    expect(summary).toContain('<v>-36</v>'); // net tax: nothing sold in December, ₹36 taken back
    const credits = unzip(zip, 'xl/worksheets/sheet3.xml');
    expect(credits).toContain('CN-0003');
    expect(credits).toContain('INV-0009');
  });

  it('prints a credit note table in the PDF', () => {
    const pdf = gstReportPdf(report).toString('latin1');
    expect(pdf).toContain('(Credit notes \\(output tax taken back\\)) Tj');
    expect(pdf).toContain('(CN-0003)');
  });
});
