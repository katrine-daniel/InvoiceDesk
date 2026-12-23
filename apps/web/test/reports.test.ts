import { describe, expect, it } from 'vitest';
import { parseReportForm } from '../lib/reports';

describe('GST report form', () => {
  it('defaults to this month', () => {
    expect(parseReportForm({}, '2026-12-23')).toEqual({ ok: true, query: { month: '2026-12' }, qs: '?month=2026-12' });
  });

  it('reads a month and a status', () => {
    const form = parseReportForm(
      { period: 'month', month: '2026-11', status: 'overdue', from: '2026-01-01' },
      '2026-12-23',
    );
    expect(form).toEqual({
      ok: true,
      query: { month: '2026-11', status: 'overdue' },
      qs: '?month=2026-11&status=overdue',
    });
  });

  it('reads a date range when the range is chosen', () => {
    const form = parseReportForm(
      { period: 'range', month: '2026-11', from: '2026-04-01', to: '2027-03-31' },
      '2026-12-23',
    );
    expect(form).toMatchObject({ ok: true, qs: '?from=2026-04-01&to=2027-03-31' });
  });

  it('explains what is wrong and keeps what was typed', () => {
    expect(parseReportForm({ period: 'range', from: '2026-04-01' }, '2026-12-23')).toEqual({
      ok: false,
      message: 'Send a month, or both from and to',
      values: { from: '2026-04-01' },
    });
    expect(parseReportForm({ period: 'range', from: '2026-01-01', to: '2027-06-01' }, '2026-12-23')).toMatchObject({
      ok: false,
      message: 'A report covers at most one year',
    });
    expect(parseReportForm({ status: 'draft' }, '2026-12-23')).toMatchObject({ ok: false });
  });
});
