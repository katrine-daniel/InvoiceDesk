import type { GstReport, GstSalesStatus, TaxTotals } from '@invoicedesk/shared';
import { PdfReport, type PdfColumn } from './pdf';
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
    { label: `Less credit notes (${report.credits.count})`, totals: report.credits },
    { label: `Input tax (${report.purchases.count} bills)`, totals: report.purchases },
    { label: 'Net tax payable', totals: report.netTax },
  ];
}

/** The report as an Excel workbook: a summary sheet, the sales, the credit notes and the purchases. */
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
          bold: i === 3,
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
      name: 'Credit notes',
      widths: [14, 12, 14, 30, 12, 16, 14, 14, 14, 16],
      rows: [
        { cells: ['Credit note', 'Date', 'Invoice', 'Customer', 'Supply', ...taxHeads], bold: true },
        ...report.credits.notes.map((n): Row => ({
          cells: [
            n.number,
            n.date,
            n.invoiceNumber,
            n.customerName,
            n.supplyType === 'inter_state' ? 'Inter-state' : 'Intra-state',
            m(n.taxable),
            m(n.cgst),
            m(n.sgst),
            m(n.igst),
            m(n.total),
          ],
        })),
        {
          cells: [
            'Total',
            '',
            '',
            '',
            '',
            m(report.credits.taxable),
            m(report.credits.cgst),
            m(report.credits.sgst),
            m(report.credits.igst),
            m(report.credits.total),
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

/** The report as a printable A4 PDF. */
export function gstReportPdf(report: GstReport, status?: GstSalesStatus): Buffer {
  const pdf = new PdfReport();
  const money = (w: number): PdfColumn[] =>
    ['Taxable', 'CGST', 'SGST', 'IGST', 'Total'].map((header) => ({ header, width: w, align: 'right' as const }));
  const amounts = (t: TaxTotals) => [
    rupees(t.taxable),
    rupees(t.cgst),
    rupees(t.sgst),
    rupees(t.igst),
    rupees(t.total),
  ];

  pdf.line('GST report', { size: 18, bold: true, advance: 20 });
  pdf.line(`Period: ${period(report, status)}`, { size: 10, advance: 14 });
  pdf.line('Amounts in rupees. Drafts, cancelled invoices and bills waiting for review are left out.', {
    size: 8,
    advance: 28,
  });

  pdf.table(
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
  pdf.table(
    'Sales by GST rate',
    [{ header: 'Rate', width: 95 }, ...money(70).slice(0, 4)],
    report.sales.byRate.map((r) => [`${r.rate}%`, rupees(r.taxable), rupees(r.cgst), rupees(r.sgst), rupees(r.igst)]),
  );
  const listColumns = (first: string, second: string): PdfColumn[] => [
    { header: first, width: 58 },
    { header: 'Date', width: 52 },
    { header: second, width: 100 },
    ...money(60),
  ];
  pdf.table(
    'Sales (output tax)',
    listColumns('Invoice', 'Customer'),
    report.sales.invoices.map((i) => [i.number, i.date, i.customerName, ...amounts(i)]),
    { footer: ['Total', '', '', ...amounts(report.sales)] },
  );
  pdf.table(
    'Credit notes (output tax taken back)',
    listColumns('Credit note', 'Invoice / customer'),
    report.credits.notes.map((n) => [n.number, n.date, `${n.invoiceNumber} ${n.customerName}`, ...amounts(n)]),
    { footer: ['Total', '', '', ...amounts(report.credits)] },
  );
  pdf.table(
    'Purchases (input tax)',
    listColumns('Bill', 'Vendor'),
    report.purchases.bills.map((b) => [b.billNumber ?? '-', b.date, b.vendorName ?? '-', ...amounts(b)]),
    { footer: ['Total', '', '', ...amounts(report.purchases)] },
  );
  return pdf.toBuffer();
}
