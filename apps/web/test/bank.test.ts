import type { BankTransactionRecord } from '@invoicedesk/shared';
import { describe, expect, it } from 'vitest';
import { importMessage, importQuery, matchedLines } from '../lib/bank';

describe('bank page helpers', () => {
  it('describes an upload from the counts in the address', () => {
    expect(importQuery({ new: 3, duplicates: 2 })).toBe('?imported=3&skipped=2');
    expect(importMessage({ imported: '3', skipped: '2' })).toBe(
      '3 new lines imported; 2 already imported earlier and skipped.',
    );
    expect(importMessage({ imported: '1', skipped: '0' })).toBe('1 new line imported.');
    expect(importMessage({ imported: 'x' })).toBeNull();
    expect(importMessage({})).toBeNull();
  });

  it('lists matched lines only, at most the limit', () => {
    const line = (id: string, matched: boolean): BankTransactionRecord => ({
      id,
      importId: 'imp',
      date: '2026-12-02',
      description: 'NEFT',
      reference: null,
      amount: 100,
      match: matched ? { paymentId: 'p', invoiceId: 'i', invoiceNumber: 'INV-0001' } : null,
    });
    const lines = [line('a', true), line('b', false), line('c', true)];
    expect(matchedLines(lines).map((l) => l.id)).toEqual(['a', 'c']);
    expect(matchedLines(lines, 1)).toHaveLength(1);
  });
});
