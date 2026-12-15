import 'reflect-metadata';
import type { Invoice, BusinessProfile } from '@invoicedesk/shared';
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
import { AUTH_CONFIG, type AuthConfig } from '../src/config';
import { INVOICE_SOURCE, type InvoiceSource } from '../src/invoices/invoice-source';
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

export interface TestApp {
  app: INestApplication;
  store: InMemoryAccountStore;
  /** Invoices per business id; the fake source only returns the asked-for business's invoices. */
  invoices: Map<string, Invoice[]>;
  clock: { now: Date };
  http: () => ReturnType<typeof request>;
}

/** The real AppModule (guards, pipes, modules) with the database swapped for in-memory fakes. */
export async function createTestApp(): Promise<TestApp> {
  const store = new InMemoryAccountStore();
  const invoices = new Map<string, Invoice[]>();
  const clock = { now: new Date('2026-12-15T06:00:00Z') };
  const source: InvoiceSource = { listInvoices: async (businessId) => invoices.get(businessId) ?? [] };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PRISMA)
    .useValue({ $disconnect: async () => {} })
    .overrideProvider(AUTH_CONFIG)
    .useValue(testConfig)
    .overrideProvider(ACCOUNT_STORE)
    .useValue(store)
    .overrideProvider(INVOICE_SOURCE)
    .useValue(source)
    .overrideProvider(CLOCK)
    .useValue(() => clock.now)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  setupSwagger(app);
  await app.init();
  return { app, store, invoices, clock, http: () => request(app.getHttpServer()) };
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
