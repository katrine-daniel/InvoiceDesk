import { describe, expect, it } from 'vitest';
import { balanceText, parseStatementForm } from '../lib/statement';

describe('statement form', () => {
  it('defaults to the financial year so far and always sends the dates', () => {
    expect(parseStatementForm({}, '2026-12-31')).toEqual({
      ok: true,
      from: '2026-04-01',
      to: '2026-12-31',
      qs: '?from=2026-04-01&to=2026-12-31',
    });
  });

  it('reads a range', () => {
    expect(parseStatementForm({ from: ' 2026-01-01 ', to: ['2026-03-31'] }, '2026-12-31')).toMatchObject({
      ok: true,
      qs: '?from=2026-01-01&to=2026-03-31',
    });
  });

  it('explains what is wrong and keeps what was typed', () => {
    expect(parseStatementForm({ from: '2026-04-01' }, '2026-12-31')).toEqual({
      ok: false,
      message: 'Send both from and to, or neither',
      values: { from: '2026-04-01', to: undefined },
    });
    expect(parseStatementForm({ from: '2026-05-01', to: '2026-04-01' }, '2026-12-31')).toMatchObject({
      ok: false,
      message: 'from must not be after to',
    });
  });
});

describe('balanceText', () => {
  it('says who owes whom', () => {
    expect(balanceText(118_000)).toBe('₹1,180.00 owed');
    expect(balanceText(-5_000)).toBe('₹50.00 in advance');
    expect(balanceText(0)).toBe('Settled');
  });
});
