/**
 * A minimal PDF writer for plain text reports: A4 pages, Helvetica and Helvetica-Bold, ASCII text, thin rules.
 * Enough for the GST report without pulling in a PDF library.
 */

export const PAGE_WIDTH = 595;
export const PAGE_HEIGHT = 842;

// Helvetica widths (1/1000 em) for the characters used in amounts; others are close enough at 556.
const WIDTHS: Record<string, number> = { ' ': 278, ',': 278, '.': 278, '-': 333, '%': 889, '(': 333, ')': 333 };

/** Approximate width of `text` in points (exact for digits and amount punctuation). */
export function textWidth(text: string, size: number): number {
  let units = 0;
  for (const ch of text) units += WIDTHS[ch] ?? (/[il|!'jft]/.test(ch) ? 278 : /[mwMW]/.test(ch) ? 833 : 556);
  return (units * size) / 1000;
}

/** Keeps printable ASCII only and escapes the characters PDF strings treat specially. */
function pdfString(text: string): string {
  const ascii = text
    .replace(/₹/g, 'Rs.')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e]/g, '?');
  return `(${ascii.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

export interface TextOptions {
  size?: number;
  bold?: boolean;
  align?: 'left' | 'right';
}

export class PdfDocument {
  private readonly pages: string[][] = [];

  constructor() {
    this.addPage();
  }

  get pageCount(): number {
    return this.pages.length;
  }

  addPage(): void {
    this.pages.push([]);
  }

  private get ops(): string[] {
    return this.pages[this.pages.length - 1]!;
  }

  /** Text with its baseline at y (from the bottom); with align right, x is the right edge. */
  text(x: number, y: number, text: string, { size = 9, bold = false, align = 'left' }: TextOptions = {}): void {
    const left = align === 'right' ? x - textWidth(text, size) : x;
    this.ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${left.toFixed(2)} ${y.toFixed(2)} Td ${pdfString(text)} Tj ET`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, gray = 0.75): void {
    this.ops.push(`${gray} G 0.5 w ${x1} ${y1.toFixed(2)} m ${x2} ${y2.toFixed(2)} l S`);
  }

  toBuffer(): Buffer {
    const objects: string[] = [];
    const pageIds = this.pages.map((_, i) => 5 + i * 2);
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    this.pages.forEach((ops, i) => {
      const stream = ops.join('\n');
      objects[pageIds[i]!] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
      objects[pageIds[i]! + 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
    });

    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    for (let id = 1; id < objects.length; id++) {
      offsets[id] = Buffer.byteLength(out, 'latin1');
      out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
    }
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  }
}
