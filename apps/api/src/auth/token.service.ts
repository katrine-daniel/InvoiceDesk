import type { AuthTokens, UserRole } from '@invoicedesk/shared';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { AuthConfig } from '../config';

/** What an access token carries. `sub` is the user id. */
export interface AccessTokenClaims {
  sub: string;
  bid: string;
  role: UserRole;
}

export interface IssuedRefreshToken {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

const ISSUER = 'invoicedesk';
const AUDIENCE = 'invoicedesk-api';

/** Signs and checks access tokens (HS256 JWT) and makes refresh tokens (random, stored hashed). */
export class TokenService {
  private readonly jwt: JwtService;

  constructor(private readonly config: AuthConfig) {
    this.jwt = new JwtService({
      secret: config.jwtSecret,
      signOptions: { algorithm: 'HS256', issuer: ISSUER, audience: AUDIENCE, expiresIn: config.accessTokenTtlSeconds },
      verifyOptions: { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE },
    });
  }

  signAccessToken(claims: AccessTokenClaims): string {
    return this.jwt.sign({ bid: claims.bid, role: claims.role }, { subject: claims.sub, jwtid: randomUUID() });
  }

  /** The claims of a valid, unexpired access token, or null. */
  verifyAccessToken(token: string): AccessTokenClaims | null {
    try {
      const payload = this.jwt.verify<{ sub?: unknown; bid?: unknown; role?: unknown }>(token);
      if (typeof payload.sub !== 'string' || typeof payload.bid !== 'string' || typeof payload.role !== 'string')
        return null;
      return { sub: payload.sub, bid: payload.bid, role: payload.role as UserRole };
    } catch {
      return null;
    }
  }

  newRefreshToken(now: Date): IssuedRefreshToken {
    const token = randomBytes(32).toString('base64url');
    return {
      token,
      tokenHash: hashRefreshToken(token),
      expiresAt: new Date(now.getTime() + this.config.refreshTokenTtlSeconds * 1000),
    };
  }

  pair(accessToken: string, refresh: IssuedRefreshToken): AuthTokens {
    return {
      accessToken,
      expiresIn: this.config.accessTokenTtlSeconds,
      refreshToken: refresh.token,
      refreshExpiresIn: this.config.refreshTokenTtlSeconds,
      tokenType: 'Bearer',
    };
  }
}

/** Refresh tokens are 256-bit random values, so a fast hash is enough: there is nothing to brute-force. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
