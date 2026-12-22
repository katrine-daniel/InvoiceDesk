/**
 * Builds small, valid one-page PDFs with the given lines of text (Helvetica, WinAnsi), so tests can upload
 * real files without keeping binaries in the repository.
 */
export function makePdf(lines: readonly string[], { extraPages = 0 }: { extraPages?: number } = {}): Buffer {
  const escape = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const ops = ['BT', '/F1 11 Tf', '14 TL', '50 800 Td'];
  lines.forEach((line, i) => ops.push(`${i ? 'T* ' : ''}(${escape(line)}) Tj`));
  ops.push('ET');
  const stream = ops.join('\n');
  const pageCount = 1 + extraPages;
  const pageIds = Array.from({ length: pageCount }, (_, i) => 5 + i);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`,
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...pageIds.map(
      (_, i) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >>${
          i === 0 ? ' /Contents 3 0 R' : ''
        } >>`,
    ),
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A fictional vendor bill, as text lines. */
export const sampleBillLines = [
  'Sharma Paper Mart (demo)',
  'GSTIN: 27AAAAA0000A1Z5',
  'TAX INVOICE',
  'Invoice No: SPM/26-27/0142',
  'Invoice Date: 05/12/2026',
  'A4 paper, 70 gsm - 20 reams',
  'Taxable value Rs. 10,000.00',
  'CGST @ 9% 900.00',
  'SGST @ 9% 900.00',
  'Grand Total Rs. 11,800.00',
];
