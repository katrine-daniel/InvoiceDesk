import { formatINR, statementQuerySchema, statementRange, type ISODate, type Paise } from '@invoicedesk/shared';
import { queryString } from './api';

export type StatementForm =
  | { ok: true; from: ISODate; to: ISODate; qs: string }
  | { ok: false; message: string; values: { from?: string; to?: string } };

const pick = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

/**
 * Reads the statement page's search params: a from/to range, or the financial year so far when neither is
 * given. Checked with the same rules the API uses; the dates are always sent, so the page and the PDF agree.
 */
export function parseStatementForm(
  params: Record<string, string | string[] | undefined>,
  today: ISODate,
): StatementForm {
  const raw = { from: pick(params.from), to: pick(params.to) };
  const parsed = statementQuerySchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, message: parsed.error.issues[0]?.message ?? 'Choose valid dates', values: raw };
  const { from, to } = statementRange(parsed.data, today);
  return { ok: true, from, to, qs: queryString({ from, to }) };
}

/** A balance in words: what the customer owes, what they paid in advance, or settled. */
export function balanceText(balance: Paise): string {
  if (balance > 0) return `${formatINR(balance)} owed`;
  if (balance < 0) return `${formatINR(-balance)} in advance`;
  return 'Settled';
}
