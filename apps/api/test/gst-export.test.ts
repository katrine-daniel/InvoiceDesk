import { describe, expect, it } from 'vitest';
import { rupees } from '../src/reports/gst-export';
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
