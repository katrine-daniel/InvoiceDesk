import { describe, expect, it } from 'vitest';
import { loadAuthConfig } from '../src/config';

const secret = 'x'.repeat(32);

describe('auth config', () => {
  it('refuses to start without a long enough JWT secret', () => {
    expect(() => loadAuthConfig({})).toThrow(/JWT_SECRET/);
    expect(() => loadAuthConfig({ JWT_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('uses safe defaults', () => {
    expect(loadAuthConfig({ JWT_SECRET: secret })).toEqual({
      jwtSecret: secret,
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 30 * 86_400,
      bcryptRounds: 12,
    });
  });

  it('reads and checks the optional settings', () => {
    const config = loadAuthConfig({
      JWT_SECRET: secret,
      ACCESS_TOKEN_TTL_SECONDS: '300',
      REFRESH_TOKEN_TTL_DAYS: '7',
      BCRYPT_ROUNDS: '10',
    });
    expect(config).toMatchObject({ accessTokenTtlSeconds: 300, refreshTokenTtlSeconds: 7 * 86_400, bcryptRounds: 10 });
    expect(() => loadAuthConfig({ JWT_SECRET: secret, BCRYPT_ROUNDS: '3' })).toThrow(/BCRYPT_ROUNDS/);
    expect(() => loadAuthConfig({ JWT_SECRET: secret, ACCESS_TOKEN_TTL_SECONDS: 'soon' })).toThrow();
  });
});
