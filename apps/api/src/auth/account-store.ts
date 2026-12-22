import { Prisma, type PrismaClient } from '@invoicedesk/db';
import type { BusinessProfile, UserRole } from '@invoicedesk/shared';

/** A user row as the auth code needs it, including the password hash (never sent to clients). */
export interface StoredUser {
  id: string;
  businessId: string;
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string | null;
}

export interface StoredRefreshToken {
  id: string;
  userId: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface NewUser {
  email: string;
  name: string;
  role: UserRole;
  passwordHash: string;
}

export interface NewBusiness {
  name: string;
  stateCode: string;
  gstin?: string | null;
}

export interface NewRefreshToken {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
}

export type BusinessPatch = Partial<Pick<BusinessProfile, 'name' | 'stateCode' | 'gstin' | 'invoicePrefix'>>;

/** Thrown when an email address already belongs to a user. */
export class EmailTakenError extends Error {
  constructor() {
    super('An account with this email already exists');
  }
}

/**
 * Users, businesses and refresh tokens. Every read and write that belongs to a business takes its id,
 * so one business can never reach another's records. Tests use an in-memory version.
 */
export interface AccountStore {
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserById(id: string): Promise<StoredUser | null>;
  listUsers(businessId: string): Promise<StoredUser[]>;
  /** Creates the business and its owner together: both or neither. */
  registerBusiness(business: NewBusiness, owner: NewUser): Promise<{ business: BusinessProfile; user: StoredUser }>;
  createUser(businessId: string, user: NewUser): Promise<StoredUser>;
  recordLogin(userId: string, at: Date): Promise<void>;
  getBusiness(id: string): Promise<BusinessProfile | null>;
  updateBusiness(id: string, patch: BusinessPatch): Promise<BusinessProfile>;
  createRefreshToken(token: NewRefreshToken): Promise<void>;
  findRefreshToken(tokenHash: string): Promise<StoredRefreshToken | null>;
  /**
   * Marks `oldId` used and stores `next`, atomically. Returns false (and stores nothing) when `oldId` was
   * already used, so two requests racing with the same token cannot both get a new one.
   */
  rotateRefreshToken(oldId: string, next: NewRefreshToken, at: Date): Promise<boolean>;
  revokeRefreshToken(tokenHash: string, at: Date): Promise<void>;
  revokeTokenFamily(familyId: string, at: Date): Promise<void>;
  /** Deletes refresh tokens that expired before `before` (they can never be used again). Returns how many. */
  deleteExpiredRefreshTokens(before: Date): Promise<number>;
}

export const ACCOUNT_STORE = Symbol('ACCOUNT_STORE');

const userFields = {
  id: true,
  businessId: true,
  email: true,
  name: true,
  role: true,
  passwordHash: true,
} satisfies Prisma.UserSelect;

const businessFields = {
  id: true,
  name: true,
  gstin: true,
  stateCode: true,
  invoicePrefix: true,
} satisfies Prisma.BusinessSelect;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export class PrismaAccountStore implements AccountStore {
  constructor(private readonly prisma: PrismaClient) {}

  findUserByEmail(email: string): Promise<StoredUser | null> {
    return this.prisma.user.findUnique({ where: { email }, select: userFields });
  }

  findUserById(id: string): Promise<StoredUser | null> {
    return this.prisma.user.findUnique({ where: { id }, select: userFields });
  }

  listUsers(businessId: string): Promise<StoredUser[]> {
    return this.prisma.user.findMany({ where: { businessId }, select: userFields, orderBy: { createdAt: 'asc' } });
  }

  async registerBusiness(
    business: NewBusiness,
    owner: NewUser,
  ): Promise<{ business: BusinessProfile; user: StoredUser }> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.business.create({
          data: { name: business.name, stateCode: business.stateCode, gstin: business.gstin ?? null },
          select: businessFields,
        });
        const user = await tx.user.create({ data: { ...owner, businessId: created.id }, select: userFields });
        return { business: created, user };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new EmailTakenError();
      throw error;
    }
  }

  async createUser(businessId: string, user: NewUser): Promise<StoredUser> {
    try {
      return await this.prisma.user.create({ data: { ...user, businessId }, select: userFields });
    } catch (error) {
      if (isUniqueViolation(error)) throw new EmailTakenError();
      throw error;
    }
  }

  async recordLogin(userId: string, at: Date): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: at } });
  }

  getBusiness(id: string): Promise<BusinessProfile | null> {
    return this.prisma.business.findUnique({ where: { id }, select: businessFields });
  }

  updateBusiness(id: string, patch: BusinessPatch): Promise<BusinessProfile> {
    return this.prisma.business.update({ where: { id }, data: patch, select: businessFields });
  }

  async createRefreshToken(token: NewRefreshToken): Promise<void> {
    await this.prisma.refreshToken.create({ data: token });
  }

  findRefreshToken(tokenHash: string): Promise<StoredRefreshToken | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, familyId: true, expiresAt: true, revokedAt: true },
    });
  }

  rotateRefreshToken(oldId: string, next: NewRefreshToken, at: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Conditional update: only one of two concurrent refreshes can flip revokedAt from null.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: oldId, revokedAt: null },
        data: { revokedAt: at },
      });
      if (count === 0) return false;
      await tx.refreshToken.create({ data: next });
      return true;
    });
  }

  async revokeRefreshToken(tokenHash: string, at: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: at } });
  }

  async revokeTokenFamily(familyId: string, at: Date): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: at } });
  }

  async deleteExpiredRefreshTokens(before: Date): Promise<number> {
    const { count } = await this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: before } } });
    return count;
  }
}
