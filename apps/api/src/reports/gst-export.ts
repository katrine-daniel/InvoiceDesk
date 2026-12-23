import type { GstReport, GstSalesStatus, TaxTotals } from '@invoicedesk/shared';
import { PAGE_HEIGHT, PAGE_WIDTH, PdfDocument } from './pdf';
import { buildXlsx, type Cell, type Row } from './xlsx';

const humanize = (value: string) => value.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** File name for a report download, e.g. gst-report-2026-12-01-to-2026-12-31.pdf. */
export function gstReportFileName(report: Pick<GstReport, 'from' | 'to'>, extension: 'xlsx' | 'pdf'): string {
  return `gst-report-${report.from}-to-${report.to}.${extension}`;
}

/** Amount in rupees with Indian digit grouping, without the currency sign (e.g. 1,23,456.00). */
export function rupees(paise: number): string {
  return (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const period = (report: GstReport, status?: GstSalesStatus) =>
  `${report.from} to ${report.to}${status ? ` (sales: ${humanize(status).toLowerCase()} only)` : ''}`;

function summaryLines(
  report: GstReport,
): { label: string; totals: Omit<TaxTotals, 'taxable'> & { taxable?: number } }[] {
  return [
    { label: `Output tax (${report.sales.count} invoices)`, totals: report.sales },
    { label: `Input tax (${report.purchases.count} bills)`, totals: report.purchases },
    { label: 'Net tax payable', totals: report.netTax },
  ];
}

/** The report as an Excel workbook: a summary sheet, the sales and the purchases. */
export function gstReportXlsx(report: GstReport, status?: GstSalesStatus): Buffer {
  const m = (paise: number): Cell => ({ paise });
  const taxHeads = ['Taxable value', 'CGST', 'SGST', 'IGST', 'Total'];
  return buildXlsx([
    {
      name: 'Summary',
      widths: [32, 16, 14, 14, 14, 16],
      rows: [
        { cells: ['GST report'], bold: true },
        { cells: ['Period', period(report, status)] },
        { cells: ['Amounts in rupees'] },
        { cells: [] },
        { cells: ['', ...taxHeads], bold: true },
        ...summaryLines(report).map(({ label, totals }, i): Row => ({
          cells: [
            label,
            totals.taxable === undefined ? null : m(totals.taxable),
            m(totals.cgst),
            m(totals.sgst),
            m(totals.igst),
            m(totals.total),
          ],
          bold: i === 2,
        })),
        { cells: [] },
        { cells: ['Sales by GST rate'], bold: true },
        { cells: ['Rate (%)', ...taxHeads.slice(0, 4)], bold: true },
        ...report.sales.byRate.map((r): Row => ({ cells: [r.rate, m(r.taxable), m(r.cgst), m(r.sgst), m(r.igst)] })),
      ],
    },
    {
      name: 'Sales',
      widths: [14, 12, 30, 12, 16, 16, 14, 14, 14, 16],
      rows: [
        {
          cells: ['Invoice', 'Date', 'Customer', 'Supply', 'Status', ...taxHeads],
          bold: true,
        },
        ...report.sales.invoices.map((i): Row => ({
          cells: [
            i.number,
            i.date,
            i.customerName,
            i.supplyType === 'inter_state' ? 'Inter-state' : 'Intra-state',
            humanize(i.status),
            m(i.taxable),
            m(i.cgst),
            m(i.sgst),
            m(i.igst),
            m(i.total),
          ],
        })),
        {
          cells: [
            'Total',
            '',
            '',
            '',
            '',
            m(report.sales.taxable),
            m(report.sales.cgst),
            m(report.sales.sgst),
            m(report.sales.igst),
            m(report.sales.total),
          ],
          bold: true,
        },
      ],
    },
    {
      name: 'Purchases',
      widths: [16, 12, 30, 18, 16, 14, 14, 14, 16],
      rows: [
        { cells: ['Bill', 'Date', 'Vendor', 'Vendor GSTIN', ...taxHeads], bold: true },
        ...report.purchases.bills.map((b): Row => ({
          cells: [
            b.billNumber ?? '',
            b.date,
            b.vendorName ?? '',
            b.vendorGstin ?? '',
            m(b.taxable),
            m(b.cgst),
            m(b.sgst),
            m(b.igst),
            m(b.total),
          ],
        })),
        {
          cells: [
            'Total',
            '',
            '',
            '',
            m(report.purchases.taxable),
            m(report.purchases.cgst),
            m(report.purchases.sgst),
            m(report.purchases.igst),
            m(report.purchases.total),
          ],
          bold: true,
        },
      ],
    },
  ]);
}

interface Column {
  header: string;
  width: number;
  align?: 'right';
}

const MARGIN = 40;
const ROW = 14;

/** The report as a printable A4 PDF. */
export function gstReportPdf(report: GstReport, status?: GstSalesStatus): Buffer {
  const doc = new PdfDocument();
  let y = PAGE_HEIGHT - MARGIN;

  const ensure = (space: number, onNewPage?: () => void) => {
    if (y - space >= MARGIN) return;
    doc.addPage();
    y = PAGE_HEIGHT - MARGIN;
    onNewPage?.();
  };

  const fit = (text: string, width: number) => {
    const max = Math.max(3, Math.floor(width / 4.2));
    return text.length > max ? `${text.slice(0, max - 3)}...` : text;
  };

  const writeRow = (columns: Column[], cells: string[], bold = false) => {
    let x = MARGIN;
    columns.forEach((c, i) => {
      const text = cells[i] ?? '';
      if (c.align === 'right') doc.text(x + c.width - 4, y, text, { size: 8, bold, align: 'right' });
      else doc.text(x, y, fit(text, c.width - 4), { size: 8, bold });
      x += c.width;
    });
  };

  const table = (title: string, columns: Column[], rows: string[][], footer?: string[]) => {
    const header = () => {
      writeRow(
        columns,
        columns.map((c) => c.header),
        true,
      );
      doc.line(MARGIN, y - 4, PAGE_WIDTH - MARGIN, y - 4);
      y -= ROW + 2;
    };
    ensure(ROW * 4);
    doc.text(MARGIN, y, title, { size: 12, bold: true });
    y -= ROW + 6;
    header();
    if (rows.length === 0) {
      doc.text(MARGIN, y, 'None in this period.', { size: 9 });
      y -= ROW;
    }
    for (const row of rows) {
      ensure(ROW, header);
      writeRow(columns, row);
      y -= ROW;
    }
    if (footer) {
      ensure(ROW + 4, header);
      doc.line(MARGIN, y + ROW - 4, PAGE_WIDTH - MARGIN, y + ROW - 4);
      writeRow(columns, footer, true);
      y -= ROW;
    }
    y -= ROW;
  };

  const money = (w: number): Column[] =>
    ['Taxable', 'CGST', 'SGST', 'IGST', 'Total'].map((header) => ({ header, width: w, align: 'right' as const }));
  const amounts = (t: TaxTotals) => [
    rupees(t.taxable),
    rupees(t.cgst),
    rupees(t.sgst),
    rupees(t.igst),
    rupees(t.total),
  ];

  doc.text(MARGIN, y, 'GST report', { size: 18, bold: true });
  y -= 20;
  doc.text(MARGIN, y, `Period: ${period(report, status)}`, { size: 10 });
  y -= 14;
  doc.text(MARGIN, y, 'Amounts in rupees. Drafts, cancelled invoices and bills waiting for review are left out.', {
    size: 8,
  });
  y -= 28;

  table(
    'Summary',
    [{ header: '', width: 165 }, ...money(70)],
    summaryLines(report).map(({ label, totals }) => [
      label,
      totals.taxable === undefined ? '' : rupees(totals.taxable),
      rupees(totals.cgst),
      rupees(totals.sgst),
      rupees(totals.igst),
      rupees(totals.total),
    ]),
  );
  table(
    'Sales by GST rate',
    [{ header: 'Rate', width: 95 }, ...money(70).slice(0, 4)],
    report.sales.byRate.map((r) => [`${r.rate}%`, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst)]),
  );
  const listColumns = (first: string, second: string): Column[] => [
    { header: first, width: 58 },
    { header: 'Date', width: 52 },
    { header: second, width: 100 },
    ...money(60),
  ];
  table(
    'Sales (output tax)',
    listColumns('Invoice', 'Customer'),
    report.sales.invoices.map((i) => [i.number, i.date, i.customerName, ...amounts(i)]),
    ['Total', '', '', ...amounts(report.sales)],
  );
  table(
    'Purchases (input tax)',
    listColumns('Bill', 'Vendor'),
    report.purchases.bills.map((b) => [b.billNumber ?? '-', b.date, b.vendorName ?? '-', ...amounts(b)]),
    ['Total', '', '', ...amounts(report.purchases)],
  );
  return doc.toBuffer();
}
