/**
 * Demo data: one business in Haryana with a mix of paid, part-paid, due, overdue and draft invoices.
 * Dates are relative to today so the demo always shows every status. All names are fictional.
 *
 *   DATABASE_URL=postgresql://... npm run seed -w @invoicedesk/db
 *
 * Set DEMO_PASSWORD to give the demo owner (owner@printnsign.example) a password so you can sign in.
 * Without it the user is created with no password and cannot sign in. No password is stored in the repo.
 */
import { formatInvoiceNumber, passwordSchema, todayIn } from '@invoicedesk/shared';
import { hash } from 'bcryptjs';
import { createPrismaClient, fromISODate, type InvoiceState, type PaymentMethod } from '../src';

const prisma = createPrismaClient();
const today = todayIn();

function day(offset: number): Date {
  const d = fromISODate(today);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
}

type Item = [description: string, quantity: string, unitPriceRupees: number, gstRate: number, discountRupees?: number];
type Pay = [daysFromToday: number, rupees: number, method: PaymentMethod];

async function main(): Promise<void> {
  // Deleting the business cascades to its users, customers, products, invoices, items, payments and expenses.
  await prisma.business.deleteMany({ where: { name: 'Print N Sign Studio (demo)' } });

  const business = await prisma.business.create({
    data: {
      name: 'Print N Sign Studio (demo)',
      gstin: '06AAAAA0000A1Z5',
      stateCode: '06',
      invoicePrefix: 'PNS',
    },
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
      {
        name: 'Sharma Traders',
        stateCode: '06',
        email: 'accounts@sharma-traders.example',
        address: 'Shop 12, Sadar Bazaar, Gurugram, Haryana',
      },
      { name: 'Gupta Hardware', stateCode: '06', phone: '+91 90000 00001' },
      { name: 'Delhi Bakers Co.', stateCode: '07', email: 'billing@delhibakers.example' },
      { name: 'Mehta Clinic', stateCode: '06', phone: '+91 90000 00002' },
    ].map((data) => prisma.customer.create({ data: { ...data, businessId: business.id } })),
  );
  // The catalogue the invoice form picks items from. Prices in paise, before GST.
  const products = [
    { name: 'Flex banner printing', kind: 'goods', code: '4911', unit: 'sq ft', unitPrice: 2_500, gstRate: 18 },
    { name: 'Visiting cards (box of 100)', kind: 'goods', code: '4911', unit: 'box', unitPrice: 45_000, gstRate: 18 },
    { name: 'Acrylic sign board', kind: 'goods', code: '3926', unit: 'pcs', unitPrice: 350_000, gstRate: 18 },
    { name: 'Graphic design', kind: 'service', code: '998391', unit: 'hour', unitPrice: 80_000, gstRate: 18 },
    { name: 'Sign installation', kind: 'service', code: '998729', unit: null, unitPrice: 150_000, gstRate: 18 },
  ] as const;
  await prisma.product.createMany({ data: products.map((p) => ({ ...p, businessId: business.id })) });

  const [sharma, gupta, delhiBakers, mehta] = customers as [
    (typeof customers)[number],
    (typeof customers)[number],
    (typeof customers)[number],
    (typeof customers)[number],
  ];

  const invoices: {
    sequence: number;
    customer: (typeof customers)[number];
    issued: number;
    termsDays: number;
    state: InvoiceState;
    items: Item[];
    payments: Pay[];
  }[] = [
    {
      sequence: 1,
      customer: sharma,
      issued: -60,
      termsDays: 15,
      state: 'sent',
      items: [['Shop board, flex', '1', 12_000, 18]],
      payments: [[-50, 14_160, 'upi']],
    },
    {
      sequence: 2,
      customer: gupta,
      issued: -40,
      termsDays: 15,
      state: 'sent',
      items: [
        ['Visiting cards (box of 100)', '10', 350, 18],
        ['Letterheads (ream)', '2', 1_800, 12],
      ],
      payments: [],
    },
    {
      sequence: 3,
      customer: delhiBakers,
      issued: -30,
      termsDays: 30,
      state: 'sent',
      items: [
        ['Menu boards', '4', 2_500, 18],
        ['Window vinyl (sq ft)', '42.5', 90, 18],
      ],
      payments: [[-20, 5_000, 'bank_transfer']],
    },
    {
      sequence: 4,
      customer: mehta,
      issued: -10,
      termsDays: 15,
      state: 'sent',
      items: [['Glow sign board', '1', 18_500, 18]],
      payments: [],
    },
    {
      sequence: 5,
      customer: sharma,
      issued: -5,
      termsDays: 30,
      state: 'sent',
      items: [['Pamphlets (1000)', '5', 1_400, 5, 500]],
      payments: [],
    },
    {
      sequence: 6,
      customer: gupta,
      issued: -2,
      termsDays: 15,
      state: 'sent',
      items: [['Banner, 10x4 ft', '2', 1_600, 18]],
      payments: [[-1, 2_000, 'cash']],
    },
    {
      sequence: 7,
      customer: delhiBakers,
      issued: 0,
      termsDays: 30,
      state: 'draft',
      items: [['Festive standee', '3', 2_200, 18]],
      payments: [],
    },
  ];

  for (const inv of invoices) {
    await prisma.invoice.create({
      data: {
        businessId: business.id,
        customerId: inv.customer.id,
        number: formatInvoiceNumber('PNS', inv.sequence),
        issueDate: day(inv.issued),
        dueDate: day(inv.issued + inv.termsDays),
        supplyType: inv.customer.stateCode === business.stateCode ? 'intra_state' : 'inter_state',
        state: inv.state,
        items: {
          create: inv.items.map(([description, quantity, unitPriceRupees, gstRate, discountRupees = 0], i) => ({
            position: i + 1,
            description,
            quantity,
            unitPrice: unitPriceRupees * 100,
            gstRate,
            discount: discountRupees * 100,
          })),
        },
        payments: {
          create: inv.payments.map(([offset, rupees, method]) => ({ date: day(offset), amount: rupees * 100, method })),
        },
      },
    });
  }

  // Expenses of the last three months, so the dashboard shows where money goes. Amounts in paise.
  const expenses = [
    { date: day(-75), category: 'rent', amount: 18_000_00, method: 'bank_transfer', payee: 'Shop owner' },
    { date: day(-45), category: 'rent', amount: 18_000_00, method: 'bank_transfer', payee: 'Shop owner' },
    { date: day(-15), category: 'rent', amount: 18_000_00, method: 'bank_transfer', payee: 'Shop owner' },
    { date: day(-40), category: 'utilities', amount: 3_450_00, method: 'upi', description: 'Electricity' },
    { date: day(-10), category: 'utilities', amount: 3_120_00, method: 'upi', description: 'Electricity' },
    { date: day(-20), category: 'travel', amount: 1_800_00, method: 'cash', description: 'Fuel for site visits' },
    { date: day(-5), category: 'software', amount: 999_00, method: 'card', payee: 'Design software' },
    { date: day(-2), category: 'office', amount: 640_00, method: 'cash', description: 'Printer paper' },
  ] as const;
  await prisma.expense.createMany({ data: expenses.map((e) => ({ ...e, businessId: business.id })) });

  // The next invoice created in the app continues the demo's numbering.
  await prisma.business.update({
    where: { id: business.id },
    data: { nextInvoiceNumber: Math.max(...invoices.map((i) => i.sequence)) + 1 },
  });

  console.log(
    `Seeded "${business.name}" with 1 user, ${customers.length} customers, ${products.length} products, ` +
      `${invoices.length} invoices and ${expenses.length} expenses.`,
  );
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
