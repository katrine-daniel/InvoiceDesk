import type { BankTransactionRecord } from '@invoicedesk/shared';
import { queryString } from './api';

export interface ImportCounts {
  new: number;
  duplicates: number;
}

/** What the bank page says after an upload, from the counts it gets back in the address. */
export function importMessage(params: Record<string, string | string[] | undefined>): string | null {
  const read = (key: string) => {
    const value = Array.isArray(params[key]) ? params[key][0] : params[key];
    return value !== undefined && /^\d+$/.test(value) ? Number(value) : null;
  };
  const fresh = read('imported');
  const duplicates = read('skipped');
  if (fresh === null) return null;
  const lines = `${fresh} new line${fresh === 1 ? '' : 's'} imported`;
  return duplicates ? `${lines}; ${duplicates} already imported earlier and skipped.` : `${lines}.`;
}

export const importQuery = (counts: ImportCounts) => queryString({ imported: counts.new, skipped: counts.duplicates });

/** Matched lines, newest first, for the "recently matched" list. */
export function matchedLines(lines: readonly BankTransactionRecord[], limit = 20): BankTransactionRecord[] {
  return lines.filter((l) => l.match !== null).slice(0, limit);
}
