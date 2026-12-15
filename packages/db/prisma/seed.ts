/**
 * Demo data: one business in Haryana with a mix of paid, part-paid, due, overdue and draft invoices.
 * Dates are relative to today so the demo always shows every status. All names are fictional.
 *
 *   DATABASE_URL=postgresql://... npm run seed -w @invoicedesk/db
 *
 * Set DEMO_PASSWORD to give the demo owner (owner@printnsign.example) a password so you can sign in.
 * Without it the user is created with no password and cannot sign in. No password is stored in the repo.
 */
import { passwordSchema, todayIn } from '@invoicedesk/shared';
import { hash } from 'bcryptjs';
import { createPrismaClient, fromISODate, type InvoiceState, type PaymentMethod } from '../src';

const prisma = createPrismaClient();
const today = todayIn();

function day(offset: number): Date {
  const d = fromISODate(today);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
}

type Line = [description: string, quantity: string, unitPriceRupees: number, gstRate: number];
type Pay = [daysFromToday: number, rupees: number, method: PaymentMethod];

async function main(): Promise<void> {
  // Deleting the business cascades to its users, customers, invoices, items and payments.
  await prisma.business.deleteMany({ where: { name: 'Print N Sign Studio (demo)' } });

  const business = await prisma.business.create({
    data: { name: 'Print N Sign Studio (demo)', gstin: '06AAAAA0000A1Z5', stateCode: '06' },
  });

  // The demo owner. The password comes from DEMO_PASSWORD, so none is written into the repository.
  const demoPassword = process.env.DEMO_PASSWORD;
  if (demoPassword !== undefined && !passwordSchema.safeParse(demoPassword).success)
    throw new Error('DEMO_PASSWORD must be 8 to 72 bytes long with at least one letter and one digit.');
  await prisma.user.create({
    data: {
      businessId: business.id,
      email: 'owner@printnsign.example',
      name: 'Demo Owner',
      role: 'owner',
      passwordHash: demoPassword ? await hash(demoPassword, 12) : null,
    },
  });

  const customers = await Promise.all(
    [
      { name: 'Sharma Traders', stateCode: '06', email: 'accounts@sharma-traders.example' },
      { name: 'Gupta Hardware', stateCode: '06', phone: '+91 90000 00001' },
      { name: 'Delhi Bakers Co.', stateCode: '07', email: 'billing@delhibakers.example' },
      { name: 'Mehta Clinic', stateCode: '06', phone: '+91 90000 00002' },
    ].map((data) => prisma.customer.create({ data: { ...data, businessId: business.id } })),
  );
  const [sharma, gupta, delhiBakers, mehta] = customers as [
    (typeof customers)[number],
    (typeof customers)[number],
    (typeof customers)[number],
    (typeof customers)[number],
  ];

  const invoices: {
    number: string;
    customer: (typeof customers)[number];
    issued: number;
    termsDays: number;
    state: InvoiceState;
    lines: Line[];
    payments: Pay[];
  }[] = [
    {
      number: 'PNS-001',
      customer: sharma,
      issued: -60,
      termsDays: 15,
      state: 'issued',
      lines: [['Shop board, flex', '1', 12_000, 18]],
      payments: [[-50, 14_160, 'upi']],
    },
    {
      number: 'PNS-002',
      customer: gupta,
      issued: -40,
      termsDays: 15,
      state: 'issued',
      lines: [
        ['Visiting cards (box of 100)', '10', 350, 18],
        ['Letterheads (ream)', '2', 1_800, 12],
      ],
      payments: [],
    },
    {
      number: 'PNS-003',
      customer: delhiBakers,
      issued: -30,
      termsDays: 30,
      state: 'issued',
      lines: [
        ['Menu boards', '4', 2_500, 18],
        ['Window vinyl (sq ft)', '42.5', 90, 18],
      ],
      payments: [[-20, 5_000, 'bank_transfer']],
    },
    {
      number: 'PNS-004',
      customer: mehta,
      issued: -10,
      termsDays: 15,
      state: 'issued',
      lines: [['Glow sign board', '1', 18_500, 18]],
      payments: [],
    },
    {
      number: 'PNS-005',
      customer: sharma,
      issued: -5,
      termsDays: 30,
      state: 'issued',
      lines: [['Pamphlets (1000)', '5', 1_400, 5]],
      payments: [],
    },
    {
      number: 'PNS-006',
      customer: gupta,
      issued: -2,
      termsDays: 15,
      state: 'issued',
      lines: [['Banner, 10x4 ft', '2', 1_600, 18]],
      payments: [[-1, 2_000, 'cash']],
    },
    {
      number: 'PNS-007',
      customer: delhiBakers,
      issued: 0,
      termsDays: 30,
      state: 'draft',
      lines: [['Festive standee', '3', 2_200, 18]],
      payments: [],
    },
  ];

  for (const inv of invoices) {
    await prisma.invoice.create({
      data: {
        businessId: business.id,
        customerId: inv.customer.id,
        number: inv.number,
        issueDate: day(inv.issued),
        dueDate: day(inv.issued + inv.termsDays),
        supplyType: inv.customer.stateCode === business.stateCode ? 'intra_state' : 'inter_state',
        state: inv.state,
        items: {
          create: inv.lines.map(([description, quantity, unitPriceRupees, gstRate], i) => ({
            position: i + 1,
            description,
            quantity,
            unitPrice: unitPriceRupees * 100,
            gstRate,
          })),
        },
        payments: {
          create: inv.payments.map(([offset, rupees, method]) => ({ date: day(offset), amount: rupees * 100, method })),
        },
      },
    });
  }

  console.log(`Seeded "${business.name}" with 1 user, ${customers.length} customers and ${invoices.length} invoices.`);
  console.log(
    demoPassword
      ? 'Sign in as owner@printnsign.example with the password from DEMO_PASSWORD.'
      : 'The demo user has no password; set DEMO_PASSWORD and seed again to sign in as owner@printnsign.example.',
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
