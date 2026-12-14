import type { Paise } from './types';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });

/** Formats paise as Indian rupees with lakh/crore grouping, e.g. 12345678 -> "₹1,23,456.78". */
export function formatINR(amount: Paise): string {
  assertPaise(amount);
  return inr.format(amount / 100);
}

/**
 * Converts a rupee amount typed by a person ("1,250.50", "₹ 99", 1250.5) to paise.
 * Throws on anything that is not a non-negative amount with at most two decimals.
 */
export function rupeesToPaise(input: string | number): Paise {
  const text = String(input).replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new RangeError(`Not a valid rupee amount: ${String(input)}`);
  const [whole, fraction = ''] = text.split('.') as [string, string?];
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function assertPaise(amount: Paise): void {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`Amount must be a whole number of paise: ${amount}`);
}
