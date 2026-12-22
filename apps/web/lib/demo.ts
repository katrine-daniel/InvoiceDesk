import { todayIn, type Invoice, type InvoiceItem, type ISODate, type Payment } from '@invoicedesk/shared';

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: ISODate, days: number): ISODate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type Row = [
  number: string,
  customer: string,
  issuedDaysAgo: number,
  termsDays: number,
  lines: [string, number, number][],
  paid: [number, number][],
  draft?: boolean,
];

// The same fictional print shop as the database seed. Amounts are in rupees, dates relative to today.
const ROWS: Row[] = [
  ['PNS-0001', 'Sharma Traders', 60, 15, [['Shop board, flex', 1, 12_000]], [[50, 14_160]]],
  [
    'PNS-0002',
    'Gupta Hardware',
    40,
    15,
    [
      ['Visiting cards (box of 100)', 10, 350],
      ['Letterheads (ream)', 2, 1_800],
    ],
    [],
  ],
  [
    'PNS-0003',
    'Delhi Bakers Co.',
    30,
    30,
    [
      ['Menu boards', 4, 2_500],
      ['Window vinyl (sq ft)', 42.5, 90],
    ],
    [[20, 5_000]],
  ],
  ['PNS-0004', 'Mehta Clinic', 10, 15, [['Glow sign board', 1, 18_500]], []],
  ['PNS-0005', 'Sharma Traders', 5, 30, [['Pamphlets (1000)', 5, 1_400]], []],
  ['PNS-0006', 'Gupta Hardware', 2, 15, [['Banner, 10x4 ft', 2, 1_600]], [[1, 2_000]]],
  ['PNS-0007', 'Delhi Bakers Co.', 0, 30, [['Festive standee', 3, 2_200]], [], true],
];

const GST: Record<string, InvoiceItem['gstRate']> = { 'Letterheads (ream)': 12, 'Pamphlets (1000)': 5 };

export function demoInvoices(today: ISODate = todayIn()): Invoice[] {
  return ROWS.map(([number, customerName, issuedDaysAgo, termsDays, lines, paid, draft]): Invoice => {
    const issueDate = addDays(today, -issuedDaysAgo);
    return {
      id: number,
      number,
      customerName,
      issueDate,
      dueDate: addDays(issueDate, termsDays),
      // Delhi Bakers is in another state from the (Haryana) shop, so it pays IGST.
      supplyType: customerName === 'Delhi Bakers Co.' ? 'inter_state' : 'intra_state',
      state: draft ? 'draft' : 'sent',
      items: lines.map(([description, quantity, rupees]) => ({
        description,
        quantity,
        unitPrice: rupees * 100,
        gstRate: GST[description] ?? 18,
      })),
      payments: paid.map(([daysAgo, rupees]): Payment => ({ date: addDays(today, -daysAgo), amount: rupees * 100 })),
    };
  }).reverse();
}
