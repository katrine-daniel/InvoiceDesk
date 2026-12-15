/** Settings for sign-in, read from the environment once at start-up. */
export interface AuthConfig {
  /** HMAC secret for access tokens (HS256). At least 32 characters. */
  jwtSecret: string;
  /** Access token lifetime in seconds. */
  accessTokenTtlSeconds: number;
  /** Refresh token lifetime in seconds. */
  refreshTokenTtlSeconds: number;
  /** bcrypt cost factor. */
  bcryptRounds: number;
}

export const AUTH_CONFIG = Symbol('AUTH_CONFIG');

const MIN_SECRET_LENGTH = 32;

function intFromEnv(value: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

/**
 * Reads JWT_SECRET (required), ACCESS_TOKEN_TTL_SECONDS (default 15 minutes),
 * REFRESH_TOKEN_TTL_DAYS (default 30) and BCRYPT_ROUNDS (default 12).
 * Fails fast so the API never runs with a missing or guessable secret.
 */
export function loadAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set to a random string of at least ${MIN_SECRET_LENGTH} characters ` +
        '(for example the output of `openssl rand -base64 48`).',
    );
  }
  return {
    jwtSecret,
    accessTokenTtlSeconds: intFromEnv(
      env.ACCESS_TOKEN_TTL_SECONDS,
      15 * 60,
      60,
      24 * 60 * 60,
      'ACCESS_TOKEN_TTL_SECONDS',
    ),
    refreshTokenTtlSeconds: intFromEnv(env.REFRESH_TOKEN_TTL_DAYS, 30, 1, 365, 'REFRESH_TOKEN_TTL_DAYS') * 24 * 60 * 60,
    bcryptRounds: intFromEnv(env.BCRYPT_ROUNDS, 12, 4, 15, 'BCRYPT_ROUNDS'),
  };
}
