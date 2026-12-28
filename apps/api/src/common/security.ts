import type { NextFunction, Request, Response } from 'express';

/**
 * Security headers for a JSON API, set on every response. The strict Content-Security-Policy is
 * skipped for the interactive docs page, which needs its own scripts and styles.
 */
export function securityHeaders(docsPrefix: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    if (!req.path.startsWith(docsPrefix))
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.removeHeader('X-Powered-By');
    next();
  };
}

export interface RateLimitConfig {
  enabled: boolean;
  windowMs: number;
  /** Requests per window per client for the whole API. */
  max: number;
  /** Requests per window per client for sign-in, sign-up and token refresh. */
  authMax: number;
}

function positiveInt(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number of at least 1.`);
  return n;
}

/**
 * RATE_LIMIT_ENABLED (default true), RATE_LIMIT_WINDOW_SECONDS (default 60), RATE_LIMIT_MAX
 * (default 300) and RATE_LIMIT_AUTH_MAX (default 10, for /api/auth/login, register and refresh).
 */
export function loadRateLimitConfig(env: NodeJS.ProcessEnv = process.env): RateLimitConfig {
  if (env.RATE_LIMIT_ENABLED && !['true', 'false'].includes(env.RATE_LIMIT_ENABLED))
    throw new Error('RATE_LIMIT_ENABLED must be true or false.');
  return {
    enabled: env.RATE_LIMIT_ENABLED !== 'false',
    windowMs: positiveInt(env.RATE_LIMIT_WINDOW_SECONDS, 60, 'RATE_LIMIT_WINDOW_SECONDS') * 1000,
    max: positiveInt(env.RATE_LIMIT_MAX, 300, 'RATE_LIMIT_MAX'),
    authMax: positiveInt(env.RATE_LIMIT_AUTH_MAX, 10, 'RATE_LIMIT_AUTH_MAX'),
  };
}

const AUTH_PATHS = /^\/api\/auth\/(login|register|refresh)\/?$/;

/**
 * Fixed-window rate limit per client IP, kept in memory (one API instance; a shared store would be
 * needed to scale out). Answers 429 with Retry-After once a client goes over its limit.
 */
export function rateLimiter(config: RateLimitConfig, now: () => number = Date.now) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let nextSweep = 0;
  return (req: Request, res: Response, next: NextFunction) => {
    if (!config.enabled) return next();
    const t = now();
    if (t >= nextSweep) {
      for (const [key, entry] of hits) if (entry.resetAt <= t) hits.delete(key);
      nextSweep = t + config.windowMs;
    }
    const isAuth = req.method === 'POST' && AUTH_PATHS.test(req.path);
    const limit = isAuth ? config.authMax : config.max;
    const key = `${isAuth ? 'auth' : 'all'}:${req.ip ?? 'unknown'}`;
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      entry = { count: 0, resetAt: t + config.windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    const resetSeconds = Math.ceil((entry.resetAt - t) / 1000);
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, limit - entry.count)));
    res.setHeader('RateLimit-Reset', String(resetSeconds));
    if (entry.count > limit) {
      res.setHeader('Retry-After', String(resetSeconds));
      res
        .status(429)
        .json({ statusCode: 429, error: 'Too Many Requests', message: 'Too many requests. Try again later.' });
      return;
    }
    next();
  };
}
