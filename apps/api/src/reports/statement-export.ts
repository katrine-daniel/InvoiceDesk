import type { StatementEntry } from '@invoicedesk/shared';
import { PdfReport, type PdfColumn } from './pdf';
import { rupees } from './gst-export';
import type { StatementWithBusiness } from './statement.service';

/** File name for a statement download, e.g. statement-sharma-traders-2026-04-01-to-2026-12-31.pdf. */
export function statementFileName(statement: Pick<StatementWithBusiness, 'customer' | 'from' | 'to'>): string {
  const slug =
    statement.customer.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'customer';
  return `statement-${slug}-${statement.from}-to-${statement.to}.pdf`;
}

/** A balance with Dr when the customer owes money and Cr when they paid more than they were invoiced. */
function balance(paise: number): string {
  if (paise === 0) return '0.00';
  return `${rupees(Math.abs(paise))} ${paise > 0 ? 'Dr' : 'Cr'}`;
}

/** What a ledger line is, in words. */
function details(e: StatementEntry): string {
  if (e.kind === 'invoice') return `Invoice ${e.invoiceNumber}`;
  if (e.kind === 'credit_note')
    return `Credit note ${e.creditNoteNumber ?? ''} on ${e.invoiceNumber}`.replace('  ', ' ');
  return `Payment for ${e.invoiceNumber}`;
}

/** The statement as a printable A4 PDF. */
export function statementPdf(statement: StatementWithBusiness): Buffer {
  const pdf = new PdfReport();
  pdf.line('Statement of account', { size: 18, bold: true, advance: 22 });
  pdf.line(
    `From: ${statement.business.name}${statement.business.gstin ? ` (GSTIN ${statement.business.gstin})` : ''}`,
    {
      size: 10,
      advance: 14,
    },
  );
  pdf.line(`To: ${statement.customer.name}`, { size: 10, bold: true, advance: 14 });
  if (statement.customerDetails.gstin) pdf.line(`GSTIN ${statement.customerDetails.gstin}`, { size: 9, advance: 12 });
  if (statement.customerDetails.address) {
    for (const part of statement.customerDetails.address.split(/\r?\n/).filter(Boolean))
      pdf.line(part, { size: 9, advance: 12 });
  }
  pdf.space(6);
  pdf.line(`Period: ${statement.from} to ${statement.to}`, { size: 10, advance: 14 });
  pdf.line('Amounts in rupees. Dr: owed by the customer. Cr: paid in advance.', { size: 8, advance: 24 });

  pdf.table(
    'Summary',
    [
      { header: '', width: 200 },
      { header: 'Amount', width: 110, align: 'right' },
    ],
    [
      [`Opening balance on ${statement.from}`, balance(statement.openingBalance)],
      ['Invoiced in the period', rupees(statement.totalInvoiced)],
      ['Credit notes in the period', rupees(statement.totalCredited)],
      ['Received in the period', rupees(statement.totalReceived)],
      [`Closing balance on ${statement.to}`, balance(statement.closingBalance)],
    ],
  );

  const columns: PdfColumn[] = [
    { header: 'Date', width: 65 },
    { header: 'Details', width: 160 },
    { header: 'Invoiced', width: 95, align: 'right' },
    { header: 'Paid / credited', width: 95, align: 'right' },
    { header: 'Balance', width: 100, align: 'right' },
  ];
  pdf.table(
    'Transactions',
    columns,
    [
      [statement.from, 'Opening balance', '', '', balance(statement.openingBalance)],
      ...statement.entries.map((e) => [
        e.date,
        details(e),
        e.debit ? rupees(e.debit) : '',
        e.credit ? rupees(e.credit) : '',
        balance(e.balance),
      ]),
    ],
    {
      footer: [
        statement.to,
        'Closing balance',
        rupees(statement.totalInvoiced),
        rupees(statement.totalCredited + statement.totalReceived),
        balance(statement.closingBalance),
      ],
    },
  );
  return pdf.toBuffer();
}
