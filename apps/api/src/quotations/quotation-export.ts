import type { QuotationDetail } from '@invoicedesk/shared';
import { rupees } from '../reports/gst-export';
import { PdfReport, type PdfColumn } from '../reports/pdf';

/** File name for a quotation download, e.g. quotation-QUO-0001.pdf. */
export function quotationFileName(quotation: Pick<QuotationDetail, 'number'>): string {
  return `quotation-${quotation.number.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`;
}

/** The quotation as a printable A4 PDF: who it is from and for, the items with their GST, and the totals. */
export function quotationPdf(
  quotation: QuotationDetail,
  business: { name: string; gstin: string | null; stateCode: string },
): Buffer {
  const pdf = new PdfReport();
  pdf.line(`Quotation ${quotation.number}`, { size: 18, bold: true, advance: 22 });
  pdf.line(`From: ${business.name}${business.gstin ? ` (GSTIN ${business.gstin})` : ''}`, { size: 10, advance: 14 });
  const c = quotation.customer;
  pdf.line(`To: ${c.name}${c.gstin ? ` (GSTIN ${c.gstin})` : ''}`, { size: 10, advance: 14 });
  for (const line of (c.address ?? '').split('\n').filter((l) => l.trim() !== '')) {
    pdf.line(`    ${line.trim()}`, { size: 9, advance: 12 });
  }
  pdf.line(`Date: ${quotation.issueDate}    Valid until: ${quotation.validUntil}`, { size: 10, advance: 14 });
  pdf.line(
    `Amounts in rupees. ${quotation.supplyType === 'inter_state' ? 'IGST applies (inter-state supply).' : 'CGST and SGST apply (intra-state supply).'}`,
    { size: 8, advance: 26 },
  );

  const columns: PdfColumn[] = [
    { header: '#', width: 20 },
    { header: 'Item', width: 165 },
    { header: 'Qty', width: 40, align: 'right' },
    { header: 'Rate', width: 65, align: 'right' },
    { header: 'Discount', width: 55, align: 'right' },
    { header: 'Taxable', width: 65, align: 'right' },
    { header: 'GST', width: 30, align: 'right' },
    { header: 'Amount', width: 75, align: 'right' },
  ];
  pdf.table(
    'Items',
    columns,
    quotation.items.map((item) => [
      String(item.position),
      item.description,
      String(item.quantity),
      rupees(item.unitPrice),
      item.discount ? rupees(item.discount) : '',
      rupees(item.totals.taxable),
      `${item.gstRate}%`,
      rupees(item.totals.total),
    ]),
  );

  const t = quotation.totals;
  const taxLines: [string, number][] =
    quotation.supplyType === 'inter_state'
      ? [['IGST', t.igst]]
      : [
          ['CGST', t.cgst],
          ['SGST', t.sgst],
        ];
  pdf.table(
    'Totals',
    [
      { header: '', width: 200 },
      { header: 'Amount', width: 110, align: 'right' },
    ],
    [
      ...(t.discount > 0 ? [['Discount', rupees(t.discount)]] : []),
      ['Taxable value', rupees(t.taxable)],
      ...taxLines.map(([label, value]) => [label, rupees(value)]),
    ],
    { footer: ['Total', rupees(t.total)] },
  );
  if (quotation.notes) {
    pdf.line('Notes', { size: 10, bold: true, advance: 14 });
    for (const line of quotation.notes.split('\n')) pdf.line(line, { size: 9, advance: 12 });
  }
  return pdf.toBuffer();
}
