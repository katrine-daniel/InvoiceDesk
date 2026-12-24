import { describe, expect, it } from 'vitest';
import { parseBankAmount, parseBankDate, parseBankStatement, parseCsv } from '../src';

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, CRLF and a BOM', () => {
    expect(parseCsv('\uFEFFa,"b, c","say ""hi"""\r\n1,2,3\n')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
  });

  it('keeps line breaks inside quoted cells', () => {
    expect(parseCsv('"line\none",x')).toEqual([['line\none', 'x']]);
  });
});

describe('parseBankDate', () => {
  it.each([
    ['2026-12-05', '2026-12-05'],
    ['05/12/2026', '2026-12-05'],
    ['5-12-2026', '2026-12-05'],
    ['05.12.26', '2026-12-05'],
    ['05-Dec-2026', '2026-12-05'],
    ['05 December 2026', '2026-12-05'],
  ])('reads %s', (text, iso) => {
    expect(parseBankDate(text)).toBe(iso);
  });

  it.each(['31/02/2026', '12/31/2026', 'Opening balance', '05-Foo-2026', ''])('rejects %s', (text) => {
    expect(parseBankDate(text)).toBeNull();
  });
});

describe('parseBankAmount', () => {
  it.each([
    ['1,25,000.50', 12_500_050],
    ['₹ 99', 9_900],
    ['-500', -50_000],
    ['(500.00)', -50_000],
    ['500 CR', 50_000],
    ['500 Dr', -50_000],
    ['INR 10', 1_000],
    ['', 0],
  ])('reads "%s"', (text, paise) => {
    expect(parseBankAmount(text)).toBe(paise);
  });

  it.each(['abc', '1.234', '12a'])('rejects "%s"', (text) => {
    expect(parseBankAmount(text)).toBeNull();
  });
});

describe('parseBankStatement', () => {
  it('reads credit/debit statements after account details and skips footers', () => {
    const csv = [
      'Account No,XXXX1234',
      'Statement period,01/12/2026 to 31/12/2026',
      '',
      'Txn Date,Value Date,Narration,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.,Closing Balance',
      '02/12/2026,02/12/2026,UPI/PATIL BOUTIQUE/INV-0001,UTR123,,"1,180.00","11,180.00"',
      '03/12/2026,03/12/2026,NEFT electricity bill,,250.00,,"10,930.00"',
      ',,Closing balance,,,,"10,930.00"',
    ].join('\n');
    const result = parseBankStatement(csv);
    expect(result.errors).toEqual([]);
    expect(result.lines).toEqual([
      {
        row: 5,
        date: '2026-12-02',
        description: 'UPI/PATIL BOUTIQUE/INV-0001',
        reference: 'UTR123',
        amount: 118_000,
        fingerprint: '2026-12-02|118000|utr123|upi/patil boutique/inv-0001#1',
      },
      {
        row: 6,
        date: '2026-12-03',
        description: 'NEFT electricity bill',
        reference: null,
        amount: -25_000,
        fingerprint: '2026-12-03|-25000||neft electricity bill#1',
      },
    ]);
  });

  it('reads a single amount column with a Cr/Dr type column', () => {
    const csv = 'Date,Description,Amount,Type\n2026-12-01,Cash deposit,500,CR\n2026-12-02,ATM,200,DR\n';
    expect(parseBankStatement(csv).lines.map((l) => l.amount)).toEqual([50_000, -20_000]);
  });

  it('keeps identical lines apart and lists the repeats', () => {
    const csv = 'Date,Description,Amount\n2026-12-01,UPI tea,50\n2026-12-01,UPI tea,50\n';
    const result = parseBankStatement(csv);
    expect(result.lines.map((l) => l.fingerprint)).toEqual([
      '2026-12-01|5000||upi tea#1',
      '2026-12-01|5000||upi tea#2',
    ]);
    expect(result.repeatedRows).toEqual([3]);
  });

  it('gives the same fingerprints when the same file is read again', () => {
    const csv = 'Date,Narration,Credit,Debit\n01-12-2026,Rent,,"20,000"\n';
    expect(parseBankStatement(csv).lines).toEqual(parseBankStatement(csv).lines);
  });

  it('reports bad rows with their line numbers', () => {
    const csv = [
      'Date,Description,Credit,Debit',
      '32/12/2026,Bad date,10,',
      '01/12/2026,Bad amount,ten,',
      '01/12/2026,Both,10,5',
      '01/12/2026,Nothing,,',
      '01/12/2026,,10,',
    ].join('\n');
    expect(parseBankStatement(csv).errors).toEqual([
      { row: 2, message: 'Unreadable date "32/12/2026".' },
      { row: 3, message: 'Unreadable amount.' },
      { row: 4, message: 'Both credit and debit are filled in.' },
      { row: 5, message: 'The amount is zero or missing.' },
      { row: 6, message: 'The description is empty.' },
    ]);
  });

  it('refuses a file without a usable header or without transactions', () => {
    expect(parseBankStatement('foo,bar\n1,2').errors[0]?.message).toMatch(/No header row/);
    expect(parseBankStatement('Date,Description,Amount\n').errors[0]?.message).toMatch(/no transactions/);
  });
});
