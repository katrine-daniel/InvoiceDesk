import { assertPaise } from './money';
import { GST_RATES, type InvoiceItem, type SupplyType, type TaxBreakdown } from './types';

const ZERO: TaxBreakdown = { subtotal: 0, discount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };

/**
 * GST for one invoice item. The discount comes off before tax; tax is rounded to the nearest paisa per
 * item; for intra-state supplies the odd paisa (if any) goes to SGST so CGST + SGST always equals the tax.
 */
export function lineTax(item: InvoiceItem, supplyType: SupplyType): TaxBreakdown {
  const discount = item.discount ?? 0;
  assertPaise(item.unitPrice);
  assertPaise(discount);
  if (item.unitPrice < 0) throw new RangeError('Unit price cannot be negative.');
  if (!(item.quantity > 0) || !Number.isFinite(item.quantity)) throw new RangeError('Quantity must be more than zero.');
  if (!GST_RATES.includes(item.gstRate)) throw new RangeError(`Unsupported GST rate: ${item.gstRate}%`);

  const subtotal = Math.round(item.quantity * item.unitPrice);
  if (discount < 0 || discount > subtotal) throw new RangeError('Discount must be between zero and the item amount.');
  const taxable = subtotal - discount;
  const tax = Math.round((taxable * item.gstRate) / 100);
  if (supplyType === 'inter_state') {
    return { subtotal, discount, taxable, cgst: 0, sgst: 0, igst: tax, total: taxable + tax };
  }
  const cgst = Math.floor(tax / 2);
  return { subtotal, discount, taxable, cgst, sgst: tax - cgst, igst: 0, total: taxable + tax };
}

/** Sums the GST breakdown of every item on an invoice. */
export function invoiceTotals(items: readonly InvoiceItem[], supplyType: SupplyType): TaxBreakdown {
  return items.reduce((sum, item) => {
    const t = lineTax(item, supplyType);
    return {
      subtotal: sum.subtotal + t.subtotal,
      discount: sum.discount + t.discount,
      taxable: sum.taxable + t.taxable,
      cgst: sum.cgst + t.cgst,
      sgst: sum.sgst + t.sgst,
      igst: sum.igst + t.igst,
      total: sum.total + t.total,
    };
  }, ZERO);
}

/** Place of supply: the same state as the business means CGST + SGST, another state means IGST. */
export function supplyTypeFor(businessStateCode: string, customerStateCode: string): SupplyType {
  return businessStateCode === customerStateCode ? 'intra_state' : 'inter_state';
}
