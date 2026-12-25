import { z } from 'zod';
import type { BankTransactionRecord } from './bank';
import { daysBetween } from './dates';
import type { ISODate, Paise } from './types';

/**
 * Suggests which open invoice a bank line (money received) pays. Suggestions are only hints: an invoice is
 * marked paid only after a person confirms the match, which records a payment for the line's amount.
 */

/** A sent invoice that still has a balance due. */
export interface OpenInvoice {
  id: string;
  number: string;
  customerName: string;
  issueDate: ISODate;
  dueDate: ISODate;
  balanceDue: Paise;
}

export interface MatchSuggestion {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  balanceDue: Paise;
  /** Higher is a better match; 30 or more is suggested. */
  score: number;
  reasons: string[];
}

interface LineToMatch {
  date: ISODate;
  amount: Paise;
  description: string;
  reference: string | null;
}

export const MIN_MATCH_SCORE = 30;
/** Words too common in company names to say anything about the payer. */
const COMMON_WORDS = new Set(['PVT', 'LTD', 'LIMITED', 'PRIVATE', 'THE', 'AND', 'LLP', 'INDIA', 'CO', 'COMPANY']);

const compact = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (text: string) =>
  text
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

/** True when the invoice number appears in the text, ignoring case, spaces and punctuation ("INV-12" in "INV12"), but not as the start of a longer number ("INV-1" in "INV-12"). */
export function mentionsInvoiceNumber(text: string, invoiceNumber: string): boolean {
  const needle = compact(invoiceNumber);
  if (needle.length < 3) return false;
  const haystack = compact(text);
  const endsWithDigit = /\d$/.test(needle);
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const next = haystack[at + needle.length];
    if (!endsWithDigit || next === undefined || !/\d/.test(next)) return true;
  }
  return false;
}

/** Scores one invoice against a line; null when the line cannot pay it. */
function score(line: LineToMatch, invoice: OpenInvoice): MatchSuggestion | null {
  if (invoice.balanceDue <= 0 || line.amount > invoice.balanceDue || line.date < invoice.issueDate) return null;
  const text = `${line.description} ${line.reference ?? ''}`;
  let points = 0;
  const reasons: string[] = [];
  if (mentionsInvoiceNumber(text, invoice.number)) {
    points += 60;
    reasons.push('Invoice number in the bank line');
  }
  if (line.amount === invoice.balanceDue) {
    points += 30;
    reasons.push('Amount equals the balance due');
  } else {
    points += 5;
    reasons.push('Part payment of the balance');
  }
  const lineWords = new Set(words(text));
  const nameWords = words(invoice.customerName).filter((w) => w.length >= 3 && !COMMON_WORDS.has(w));
  if (nameWords.some((w) => lineWords.has(w))) {
    points += 15;
    reasons.push('Customer name in the description');
  }
  if (Math.abs(daysBetween(invoice.dueDate, line.date)) <= 30) {
    points += 5;
    reasons.push('Paid within 30 days of the due date');
  }
  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    customerName: invoice.customerName,
    balanceDue: invoice.balanceDue,
    score: points,
    reasons,
  };
}

/** The best open invoices for a line of money received, best first; empty for money paid out. */
export function suggestMatches(line: LineToMatch, invoices: readonly OpenInvoice[], limit = 3): MatchSuggestion[] {
  if (line.amount <= 0) return [];
  const due = new Map(invoices.map((i) => [i.id, i.dueDate]));
  return invoices
    .map((invoice) => score(line, invoice))
    .filter((s): s is MatchSuggestion => s !== null && s.score >= MIN_MATCH_SCORE)
    .sort((a, b) => b.score - a.score || due.get(a.invoiceId)!.localeCompare(due.get(b.invoiceId)!))
    .slice(0, limit);
}

/** GET /bank/transactions/unmatched: money received not matched yet, with the likeliest invoices. */
export interface UnmatchedBankLine extends BankTransactionRecord {
  suggestions: MatchSuggestion[];
}

/** POST /bank/transactions/:id/match. */
export const confirmMatchSchema = z.object({ invoiceId: z.string().trim().min(1, 'Choose an invoice') }).strict();
export type ConfirmMatchInput = z.infer<typeof confirmMatchSchema>;
