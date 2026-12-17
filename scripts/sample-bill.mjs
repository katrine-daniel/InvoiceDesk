// Writes a small, fictional vendor bill as a PDF with selectable text, for trying the bill upload by hand:
//
//   node scripts/sample-bill.mjs [out.pdf]
//
// Also imported by scripts/smoke-api.mjs. Every name and number in it is made up.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const sampleBillLines = [
  'Sharma Paper Mart (demo)',
  'Shop 4, Market Road, Pune',
  'GSTIN: 27AAAAA0000A1Z5',
  'TAX INVOICE',
  'Invoice No: SPM/26-27/0142',
  'Invoice Date: 05/12/2026',
  'Bill to: Print N Sign Studio (demo)',
  'A4 paper, 70 gsm - 20 reams',
  'Taxable value Rs. 10,000.00',
  'CGST @ 9% 900.00',
  'SGST @ 9% 900.00',
  'Grand Total Rs. 11,800.00',
];

/** A valid one-page PDF (Helvetica, WinAnsi) with one line of text per entry. */
export function makePdf(lines) {
  const escape = (s) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const ops = [
    'BT',
    '/F1 11 Tf',
    '14 TL',
    '50 800 Td',
    ...lines.map((l, i) => `${i ? 'T* ' : ''}(${escape(l)}) Tj`),
    'ET',
  ];
  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2] ?? 'sample-bill.pdf';
  writeFileSync(file, makePdf(sampleBillLines));
  console.log(`Wrote ${file}`);
}
