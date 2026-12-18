import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export { Prisma, PrismaClient } from './generated/prisma/client';
export type {
  Business,
  Customer,
  Invoice,
  InvoiceItem,
  Payment,
  RefreshToken,
  Reminder,
  User,
} from './generated/prisma/client';
export * from './generated/prisma/enums';
export * from './mapping';

/** A Prisma client connected to PostgreSQL through the `pg` driver. */
export function createPrismaClient(connectionString = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) throw new Error('DATABASE_URL is not set.');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
