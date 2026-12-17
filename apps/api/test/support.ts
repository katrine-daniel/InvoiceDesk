import 'reflect-metadata';
import {
  formatInvoiceNumber,
  paginate,
  type BillDetail,
  type BillRecord,
  type BusinessProfile,
  type CustomerRecord,
  type Invoice,
  type InvoiceState,
  type SaveBillInput,
} from '@invoicedesk/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  ACCOUNT_STORE,
  EmailTakenError,
  type AccountStore,
  type BusinessPatch,
  type NewBusiness,
  type NewRefreshToken,
  type NewUser,
  type StoredRefreshToken,
  type StoredUser,
} from '../src/auth/account-store';
import { CLOCK } from '../src/auth/auth.service';
import {
  BILL_STORE,
  DuplicateBillFileError,
  type BillIdentity,
  type BillListOptions,
  type BillStore,
  type NewBill,
} from '../src/bills/bill-store';
import { AUTH_CONFIG, type AuthConfig } from '../src/config';
import {
  CUSTOMER_STORE,
  type CustomerData,
  type CustomerListOptions,
  type CustomerPatch,
  type CustomerStore,
} from '../src/customers/customer-store';
import {
  INVOICE_STORE,
  type InvoiceData,
  type InvoiceFilter,
  type InvoiceStore,
  type StoredInvoice,
} from '../src/invoices/invoice-store';
import { PDF_TEXT_READER, UnpdfTextReader, type PdfTextReader } from '../src/bills/pdf-text';
import { PRISMA } from '../src/prisma/prisma.module';
import { setupSwagger } from '../src/swagger';

export const testConfig: AuthConfig = {
  jwtSecret: 'test-secret-that-is-long-enough-for-hs256-0123456789',
  accessTokenTtlSeconds: 900,
  refreshTokenTtlSeconds: 30 * 24 * 60 * 60,
  // The lowest bcrypt cost keeps the tests fast; production uses 12.
  bcryptRounds: 4,
};

/** The same contract as PrismaAccountStore, kept in memory. */
export class InMemoryAccountStore implements AccountStore {
  businesses = new Map<string, BusinessProfile>();
  users = new Map<string, StoredUser>();
  tokens = new Map<string, StoredRefreshToken & { tokenHash: string }>();
  private seq = 0;

  private id(prefix: string): string {
    return `${prefix}_${++this.seq}`;
  }

  async findUserByEmail(email: string) {
    return [...this.users.values()].find((u) => u.email === email) ?? null;
  }
  async findUserById(id: string) {
    return this.users.get(id) ?? null;
  }
  async listUsers(businessId: string) {
    return [...this.users.values()].filter((u) => u.businessId === businessId);
  }
  async registerBusiness(business: NewBusiness, owner: NewUser) {
    if (await this.findUserByEmail(owner.email)) throw new EmailTakenError();
    const created: BusinessProfile = {
      id: this.id('biz'),
      name: business.name,
      stateCode: business.stateCode,
      gstin: business.gstin ?? null,
      invoicePrefix: 'INV',
    };
    this.businesses.set(created.id, created);
    const user = await this.createUser(created.id, owner);
    return { business: created, user };
  }
  async createUser(businessId: string, user: NewUser) {
    if (await this.findUserByEmail(user.email)) throw new EmailTakenError();
    const created: StoredUser = { id: this.id('usr'), businessId, ...user };
    this.users.set(created.id, created);
    return created;
  }
  async recordLogin() {}
  async getBusiness(id: string) {
    return this.businesses.get(id) ?? null;
  }
  async updateBusiness(id: string, patch: BusinessPatch) {
    const updated = { ...this.businesses.get(id)!, ...patch };
    this.businesses.set(id, updated);
    return updated;
  }
  async createRefreshToken(token: NewRefreshToken) {
    this.tokens.set(token.tokenHash, { id: this.id('rt'), revokedAt: null, ...token });
  }
  async findRefreshToken(tokenHash: string) {
    return this.tokens.get(tokenHash) ?? null;
  }
  async rotateRefreshToken(oldId: string, next: NewRefreshToken, at: Date) {
    const old = [...this.tokens.values()].find((t) => t.id === oldId);
    if (!old || old.revokedAt) return false;
    old.revokedAt = at;
    await this.createRefreshToken(next);
    return true;
  }
  async revokeRefreshToken(tokenHash: string, at: Date) {
    const token = this.tokens.get(tokenHash);
    if (token && !token.revokedAt) token.revokedAt = at;
  }
  async revokeTokenFamily(familyId: string, at: Date) {
    for (const t of this.tokens.values()) if (t.familyId === familyId && !t.revokedAt) t.revokedAt = at;
  }
}

/** The same contract as PrismaCustomerStore, kept in memory. */
export class InMemoryCustomerStore implements CustomerStore {
  customers = new Map<string, CustomerRecord & { businessId: string }>();
  /** Set by the invoice store so delete can refuse customers with invoices. */
  hasInvoices: (customerId: string) => boolean = () => false;
  private seq = 0;

  private find(businessId: string, id: string) {
    const c = this.customers.get(id);
    return c && c.businessId === businessId ? c : null;
  }
  private plain(c: CustomerRecord & { businessId: string }): CustomerRecord {
    const { businessId, ...record } = c;
    return record;
  }
  async list(businessId: string, { search, page, pageSize }: CustomerListOptions) {
    const q = search?.toLowerCase();
    const rows = [...this.customers.values()]
      .filter((c) => c.businessId === businessId)
      .filter((c) => !q || [c.name, c.email, c.phone, c.gstin].some((v) => v?.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({ ...this.plain(c), invoiceCount: this.hasInvoices(c.id) ? 1 : 0 }));
    return paginate(rows, page, pageSize);
  }
  async get(businessId: string, id: string) {
    const c = this.find(businessId, id);
    return c ? this.plain(c) : null;
  }
  async create(businessId: string, data: CustomerData) {
    const c = { id: `cus_${++this.seq}`, businessId, ...data };
    this.customers.set(c.id, c);
    return this.plain(c);
  }
  async update(businessId: string, id: string, patch: CustomerPatch) {
    const c = this.find(businessId, id);
    if (!c) return null;
    Object.assign(c, patch);
    return this.plain(c);
  }
  async delete(businessId: string, id: string) {
    if (!this.find(businessId, id)) return 'not_found' as const;
    if (this.hasInvoices(id)) return 'has_invoices' as const;
    this.customers.delete(id);
    return 'deleted' as const;
  }
}

/**
 * The same contract as PrismaInvoiceStore, kept in memory. `invoices` maps a business id to its invoices;
 * tests may also put plain invoices there directly. Filtering beyond the business is left to the service.
 */
export class InMemoryInvoiceStore implements InvoiceStore {
  invoices = new Map<string, Invoice[]>();
  notes = new Map<string, string | null>();
  nextNumber = new Map<string, number>();
  private seq = 0;

  constructor(
    private readonly customers: InMemoryCustomerStore,
    private readonly accounts: InMemoryAccountStore,
  ) {
    customers.hasInvoices = (customerId) =>
      [...this.invoices.values()].some((list) => list.some((i) => i.customerId === customerId));
  }

  private all(businessId: string): Invoice[] {
    if (!this.invoices.has(businessId)) this.invoices.set(businessId, []);
    return this.invoices.get(businessId)!;
  }
  private find(businessId: string, id: string): Invoice | undefined {
    return this.all(businessId).find((i) => i.id === id);
  }
  private withCustomerName(businessId: string, invoice: Invoice): Invoice {
    const customer = invoice.customerId ? this.customers.customers.get(invoice.customerId) : undefined;
    return structuredClone(
      customer && customer.businessId === businessId ? { ...invoice, customerName: customer.name } : invoice,
    );
  }

  async listInvoices(businessId: string, _filter?: InvoiceFilter) {
    return this.all(businessId).map((i) => this.withCustomerName(businessId, i));
  }
  async getInvoice(businessId: string, id: string): Promise<StoredInvoice | null> {
    const invoice = this.find(businessId, id);
    const customer = invoice?.customerId ? await this.customers.get(businessId, invoice.customerId) : null;
    if (!invoice || !customer) return null;
    return { invoice: this.withCustomerName(businessId, invoice), customer, notes: this.notes.get(id) ?? null };
  }
  async createInvoice(businessId: string, data: InvoiceData) {
    const prefix = this.accounts.businesses.get(businessId)?.invoicePrefix ?? 'INV';
    const sequence = this.nextNumber.get(businessId) ?? 1;
    this.nextNumber.set(businessId, sequence + 1);
    const invoice: Invoice = {
      id: `inv_${++this.seq}`,
      number: formatInvoiceNumber(prefix, sequence),
      customerId: data.customerId,
      customerName: '',
      issueDate: data.issueDate,
      dueDate: data.dueDate,
      supplyType: data.supplyType,
      state: 'draft',
      items: structuredClone(data.items),
      payments: [],
    };
    this.all(businessId).push(invoice);
    this.notes.set(invoice.id, data.notes);
    return invoice.id;
  }
  async updateDraft(businessId: string, id: string, data: Partial<InvoiceData>) {
    const invoice = this.find(businessId, id);
    if (!invoice || invoice.state !== 'draft') return false;
    const { notes, items, ...rest } = data;
    Object.assign(invoice, rest);
    if (items) invoice.items = structuredClone(items);
    if (notes !== undefined) this.notes.set(id, notes);
    return true;
  }
  async changeState(businessId: string, id: string, from: readonly InvoiceState[], to: InvoiceState) {
    const invoice = this.find(businessId, id);
    if (!invoice || !from.includes(invoice.state)) return false;
    invoice.state = to;
    return true;
  }
  async deleteDraft(businessId: string, id: string) {
    const list = this.all(businessId);
    const index = list.findIndex((i) => i.id === id && i.state === 'draft');
    if (index === -1) return false;
    list.splice(index, 1);
    return true;
  }
}

/** The same contract as PrismaBillStore, kept in memory. */
export class InMemoryBillStore implements BillStore {
  bills = new Map<string, { businessId: string; bill: BillDetail; sha256: string; content: Uint8Array }>();
  private seq = 0;

  private find(businessId: string, id: string) {
    const entry = this.bills.get(id);
    return entry && entry.businessId === businessId ? entry : null;
  }
  async list(businessId: string, { status, search, page, pageSize }: BillListOptions) {
    const q = search?.toLowerCase();
    const rows: BillRecord[] = [...this.bills.values()]
      .filter((e) => e.businessId === businessId && (!status || e.bill.status === status))
      .map((e) => e.bill)
      .filter(
        (b) => !q || [b.vendorName, b.vendorGstin, b.billNumber, b.fileName].some((v) => v?.toLowerCase().includes(q)),
      )
      .reverse()
      .map(({ extraction: _extraction, ...record }) => record);
    return paginate(rows, page, pageSize);
  }
  async get(businessId: string, id: string) {
    const entry = this.find(businessId, id);
    return entry ? structuredClone(entry.bill) : null;
  }
  async findByFileHash(businessId: string, sha256: string) {
    return [...this.bills.values()].find((e) => e.businessId === businessId && e.sha256 === sha256)?.bill.id ?? null;
  }
  async create(businessId: string, input: NewBill) {
    const existing = await this.findByFileHash(businessId, input.fileSha256);
    if (existing) throw new DuplicateBillFileError(existing);
    const bill: BillDetail = {
      id: `bill_${++this.seq}`,
      status: 'needs_review',
      ...input.extraction.fields,
      notes: null,
      fileName: input.fileName,
      fileSize: input.fileSize,
      pageCount: input.pageCount,
      uploadedAt: new Date('2026-12-17T06:00:00Z').toISOString(),
      extraction: structuredClone(input.extraction),
    };
    this.bills.set(bill.id, { businessId, bill, sha256: input.fileSha256, content: new Uint8Array(input.content) });
    return structuredClone(bill);
  }
  async findSavedDuplicate(businessId: string, identity: BillIdentity, exceptId: string) {
    const match = [...this.bills.values()].find(
      ({ businessId: b, bill }) =>
        b === businessId &&
        bill.status === 'saved' &&
        bill.id !== exceptId &&
        bill.billNumber === identity.billNumber &&
        (identity.vendorGstin
          ? bill.vendorGstin === identity.vendorGstin
          : bill.vendorName?.toLowerCase() === identity.vendorName.toLowerCase()),
    );
    return match?.bill.id ?? null;
  }
  async save(businessId: string, id: string, data: SaveBillInput) {
    const entry = this.find(businessId, id);
    if (!entry) return null;
    Object.assign(entry.bill, data, {
      vendorGstin: data.vendorGstin ?? null,
      notes: data.notes ?? null,
      status: 'saved',
    });
    return structuredClone(entry.bill);
  }
  async document(businessId: string, id: string) {
    const entry = this.find(businessId, id);
    return entry ? { fileName: entry.bill.fileName, content: entry.content } : null;
  }
  async delete(businessId: string, id: string) {
    return this.find(businessId, id) ? this.bills.delete(id) : false;
  }
}

export interface TestApp {
  app: INestApplication;
  store: InMemoryAccountStore;
  customers: InMemoryCustomerStore;
  invoiceStore: InMemoryInvoiceStore;
  bills: InMemoryBillStore;
  /** Invoices per business id; the fake store only returns the asked-for business's invoices. */
  invoices: Map<string, Invoice[]>;
  clock: { now: Date };
  http: () => ReturnType<typeof request>;
}

/** The real AppModule (guards, pipes, modules) with the database swapped for in-memory fakes. */
export async function createTestApp(overrides: { pdfReader?: PdfTextReader } = {}): Promise<TestApp> {
  const store = new InMemoryAccountStore();
  const customers = new InMemoryCustomerStore();
  const invoiceStore = new InMemoryInvoiceStore(customers, store);
  const bills = new InMemoryBillStore();
  const clock = { now: new Date('2026-12-15T06:00:00Z') };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PRISMA)
    .useValue({ $disconnect: async () => {} })
    .overrideProvider(AUTH_CONFIG)
    .useValue(testConfig)
    .overrideProvider(ACCOUNT_STORE)
    .useValue(store)
    .overrideProvider(CUSTOMER_STORE)
    .useValue(customers)
    .overrideProvider(INVOICE_STORE)
    .useValue(invoiceStore)
    .overrideProvider(BILL_STORE)
    .useValue(bills)
    .overrideProvider(PDF_TEXT_READER)
    .useValue(overrides.pdfReader ?? new UnpdfTextReader())
    .overrideProvider(CLOCK)
    .useValue(() => clock.now)
    .compile();
  const app = moduleRef.createNestApplication({ logger: process.env.TEST_LOG ? ['error'] : false });
  app.setGlobalPrefix('api');
  setupSwagger(app);
  await app.init();
  return {
    app,
    store,
    customers,
    invoiceStore,
    bills,
    invoices: invoiceStore.invoices,
    clock,
    http: () => request(app.getHttpServer()),
  };
}

export const signUp = {
  businessName: 'Asha Tailors (demo)',
  stateCode: '27',
  name: 'Asha',
  email: 'asha@example.com',
  password: 'stitch-2026',
};

/** Registers a business and returns its id and the owner's access token. */
export async function registerBusiness(
  t: TestApp,
  overrides: Partial<typeof signUp> = {},
): Promise<{ businessId: string; accessToken: string; refreshToken: string }> {
  const res = await t
    .http()
    .post('/api/auth/register')
    .send({ ...signUp, ...overrides })
    .expect(201);
  return {
    businessId: res.body.business.id,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}
