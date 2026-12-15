import type {
  AuthSession,
  AuthTokens,
  AuthUser,
  BusinessProfile,
  LoginInput,
  RegisterInput,
} from '@invoicedesk/shared';
import { ConflictException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_STORE, EmailTakenError, type AccountStore, type StoredUser } from './account-store';
import { PASSWORD_HASHER, type PasswordHasher } from './password-hasher';
import { hashRefreshToken, TokenService } from './token.service';

export const CLOCK = Symbol('CLOCK');
export type Clock = () => Date;

const BAD_CREDENTIALS = 'Email or password is incorrect';
const BAD_REFRESH = 'Sign in again';

/** Strips the password hash: the only shape of a user that leaves the API. */
export function toAuthUser(user: StoredUser): AuthUser {
  return { id: user.id, businessId: user.businessId, email: user.email, name: user.name, role: user.role };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(ACCOUNT_STORE) private readonly store: AccountStore,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  /** Creates a business with its first user as owner, and signs that user in. */
  async register(input: RegisterInput): Promise<AuthSession> {
    const passwordHash = await this.passwords.hash(input.password);
    try {
      const { business, user } = await this.store.registerBusiness(
        { name: input.businessName, stateCode: input.stateCode, gstin: input.gstin ?? null },
        { email: input.email, name: input.name, role: 'owner', passwordHash },
      );
      return { user: toAuthUser(user), business, tokens: await this.startSession(user) };
    } catch (error) {
      if (error instanceof EmailTakenError) throw new ConflictException(error.message);
      throw error;
    }
  }

  async login(input: LoginInput): Promise<AuthSession> {
    const user = await this.store.findUserByEmail(input.email);
    const ok = await this.passwords.verify(input.password, user?.passwordHash ?? null);
    if (!user || !ok) throw new UnauthorizedException(BAD_CREDENTIALS);
    await this.store.recordLogin(user.id, this.now());
    return {
      user: toAuthUser(user),
      business: await this.business(user.businessId),
      tokens: await this.startSession(user),
    };
  }

  /**
   * Swaps a refresh token for a new pair. Each refresh token works once: presenting one that was already
   * used means it was copied, so every token from that sign-in is revoked and the user must sign in again.
   */
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const now = this.now();
    const stored = await this.store.findRefreshToken(hashRefreshToken(refreshToken));
    if (!stored) throw new UnauthorizedException(BAD_REFRESH);
    if (stored.revokedAt) {
      await this.store.revokeTokenFamily(stored.familyId, now);
      throw new UnauthorizedException(BAD_REFRESH);
    }
    if (stored.expiresAt <= now) throw new UnauthorizedException(BAD_REFRESH);
    const user = await this.store.findUserById(stored.userId);
    if (!user) throw new UnauthorizedException(BAD_REFRESH);

    const next = this.tokens.newRefreshToken(now);
    const rotated = await this.store.rotateRefreshToken(
      stored.id,
      { userId: user.id, familyId: stored.familyId, tokenHash: next.tokenHash, expiresAt: next.expiresAt },
      now,
    );
    if (!rotated) {
      // Another request used this token at the same moment: treat it as reuse.
      await this.store.revokeTokenFamily(stored.familyId, now);
      throw new UnauthorizedException(BAD_REFRESH);
    }
    return this.tokens.pair(this.accessTokenFor(user), next);
  }

  /** Signs out one session by revoking its refresh token. Unknown or used tokens are ignored. */
  async logout(refreshToken: string): Promise<void> {
    await this.store.revokeRefreshToken(hashRefreshToken(refreshToken), this.now());
  }

  async me(userId: string): Promise<{ user: AuthUser; business: BusinessProfile }> {
    const user = await this.store.findUserById(userId);
    if (!user) throw new UnauthorizedException();
    return { user: toAuthUser(user), business: await this.business(user.businessId) };
  }

  private async business(id: string): Promise<BusinessProfile> {
    const business = await this.store.getBusiness(id);
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }

  private accessTokenFor(user: StoredUser): string {
    return this.tokens.signAccessToken({ sub: user.id, bid: user.businessId, role: user.role });
  }

  private async startSession(user: StoredUser): Promise<AuthTokens> {
    const refresh = this.tokens.newRefreshToken(this.now());
    await this.store.createRefreshToken({
      userId: user.id,
      familyId: randomUUID(),
      tokenHash: refresh.tokenHash,
      expiresAt: refresh.expiresAt,
    });
    return this.tokens.pair(this.accessTokenFor(user), refresh);
  }
}
