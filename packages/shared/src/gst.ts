import { assertPaise } from './money';
import { GST_RATES, type InvoiceLine, type SupplyType, type TaxBreakdown } from './types';

const ZERO: TaxBreakdown = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };

/**
 * GST for one invoice line. Tax is rounded to the nearest paisa per line; for intra-state
 * supplies the odd paisa (if any) goes to SGST so CGST + SGST always equals the tax charged.
 */
export function lineTax(line: InvoiceLine, supplyType: SupplyType): TaxBreakdown {
  assertPaise(line.unitPrice);
  if (line.unitPrice < 0) throw new RangeError('Unit price cannot be negative.');
  if (!(line.quantity > 0) || !Number.isFinite(line.quantity)) throw new RangeError('Quantity must be more than zero.');
  if (!GST_RATES.includes(line.gstRate)) throw new RangeError(`Unsupported GST rate: ${line.gstRate}%`);

  const taxable = Math.round(line.quantity * line.unitPrice);
  const tax = Math.round((taxable * line.gstRate) / 100);
  if (supplyType === 'inter_state') return { taxable, cgst: 0, sgst: 0, igst: tax, total: taxable + tax };
  const cgst = Math.floor(tax / 2);
  return { taxable, cgst, sgst: tax - cgst, igst: 0, total: taxable + tax };
}

/** Sums the GST breakdown of every line on an invoice. */
export function invoiceTotals(lines: readonly InvoiceLine[], supplyType: SupplyType): TaxBreakdown {
  return lines.reduce((sum, line) => {
    const t = lineTax(line, supplyType);
    return {
      taxable: sum.taxable + t.taxable,
      cgst: sum.cgst + t.cgst,
      sgst: sum.sgst + t.sgst,
      igst: sum.igst + t.igst,
      total: sum.total + t.total,
    };
  }, ZERO);
}
