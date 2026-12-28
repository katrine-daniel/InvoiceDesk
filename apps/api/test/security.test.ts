import { BadRequestException, type ArgumentsHost, type LogLevel } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { AllExceptionsFilter } from '../src/common/http-exception.filter';
import { JsonLogger, loadLogLevel } from '../src/common/logging';
import { loadRateLimitConfig } from '../src/common/security';
import { createTestApp, signUp, type TestApp } from './support';

function memoryLogger() {
  const lines: { level: LogLevel; entry: Record<string, unknown> }[] = [];
  const logger = new JsonLogger(
    'log',
    (line, level) => lines.push({ level, entry: JSON.parse(line) as Record<string, unknown> }),
    () => new Date('2026-12-28T10:00:00Z'),
  );
  return { logger, lines };
}

describe('security headers and request ids', () => {
  let t: TestApp;
  afterEach(async () => t?.app.close());

  it('sets strict headers on API responses and gives every request an id', async () => {
    t = await createTestApp();
    const res = await t.http().get('/api/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps a safe incoming request id and replaces an unsafe one', async () => {
    t = await createTestApp();
    const kept = await t.http().get('/api/health').set('X-Request-Id', 'abc-123');
    expect(kept.headers['x-request-id']).toBe('abc-123');
    const replaced = await t.http().get('/api/health').set('X-Request-Id', 'bad id with spaces');
    expect(replaced.headers['x-request-id']).not.toContain('bad');
  });

  it('logs one structured line per request without the query string', async () => {
    const { logger, lines } = memoryLogger();
    t = await createTestApp({ logger });
    await t.http().get('/api/health?token=secret').expect(200);
    await t.http().get('/api/nothing-here').expect(404);
    const requests = lines.filter((l) => l.entry.msg === 'request');
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({ level: 'log', entry: { method: 'GET', path: '/api/health', status: 200 } });
    expect(JSON.stringify(requests[0]?.entry)).not.toContain('secret');
    expect(requests[1]).toMatchObject({ level: 'warn', entry: { status: 404 } });
  });

  it('answers unknown routes and broken JSON with a JSON error', async () => {
    t = await createTestApp();
    const missing = await t.http().get('/api/nothing-here').expect(404);
    expect(missing.body).toMatchObject({ statusCode: 404 });
    const broken = await t
      .http()
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);
    expect(broken.body).toMatchObject({ statusCode: 400 });
  });
});

describe('rate limiting', () => {
  let t: TestApp;
  afterEach(async () => t?.app.close());

  it('limits sign-in attempts per client with 429 and Retry-After', async () => {
    t = await createTestApp({ rateLimit: { enabled: true, authMax: 3 } });
    const login = { email: signUp.email, password: 'wrong-password-123' };
    for (let i = 0; i < 3; i++) {
      const res = await t.http().post('/api/auth/login').send(login);
      expect(res.status).toBe(401);
      expect(res.headers['ratelimit-remaining']).toBe(String(2 - i));
    }
    const blocked = await t.http().post('/api/auth/login').send(login).expect(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body.message).toMatch(/Too many requests/);
    // The general limit is counted separately.
    await t.http().get('/api/health').expect(200);
  });

  it('limits all requests with the general limit', async () => {
    t = await createTestApp({ rateLimit: { enabled: true, max: 2 } });
    await t.http().get('/api/health').expect(200);
    await t.http().get('/api/health').expect(200);
    await t.http().get('/api/health').expect(429);
  });

  it('reads and checks its settings', () => {
    expect(loadRateLimitConfig({})).toEqual({ enabled: true, windowMs: 60_000, max: 300, authMax: 10 });
    expect(
      loadRateLimitConfig({ RATE_LIMIT_WINDOW_SECONDS: '30', RATE_LIMIT_MAX: '50', RATE_LIMIT_AUTH_MAX: '5' }),
    ).toEqual({ enabled: true, windowMs: 30_000, max: 50, authMax: 5 });
    expect(loadRateLimitConfig({ RATE_LIMIT_ENABLED: 'false' }).enabled).toBe(false);
    expect(() => loadRateLimitConfig({ RATE_LIMIT_ENABLED: 'yes' })).toThrow(/RATE_LIMIT_ENABLED/);
    expect(() => loadRateLimitConfig({ RATE_LIMIT_MAX: '0' })).toThrow(/RATE_LIMIT_MAX/);
  });
});

describe('central error handling', () => {
  function host(locals: Record<string, unknown> = { requestId: 'req-1' }) {
    const res = {
      locals,
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
    };
    const argumentsHost = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
    return { res, argumentsHost };
  }

  it('keeps the body of HTTP errors', () => {
    const { logger, lines } = memoryLogger();
    const { res, argumentsHost } = host();
    new AllExceptionsFilter(logger).catch(new BadRequestException('Bad date'), argumentsHost);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ statusCode: 400, message: 'Bad date' });
    expect(lines).toHaveLength(0);
  });

  it('hides unexpected errors behind a 500 with the request id and logs the stack', () => {
    const { logger, lines } = memoryLogger();
    const { res, argumentsHost } = host();
    new AllExceptionsFilter(logger).catch(new Error('database password is hunter2'), argumentsHost);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ statusCode: 500, message: 'Internal server error', requestId: 'req-1' });
    expect(lines[0]).toMatchObject({ level: 'error', entry: { context: 'Exceptions', requestId: 'req-1' } });
    expect(lines[0]?.entry.stack).toContain('Error: database password');
  });
});

describe('JSON logger', () => {
  it('writes one JSON object per line and skips levels below the minimum', () => {
    const lines: string[] = [];
    const logger = new JsonLogger(
      'warn',
      (line) => lines.push(line),
      () => new Date('2026-12-28T10:00:00Z'),
    );
    logger.log('ignored');
    logger.warn('Careful', 'Scheduler');
    expect(lines.map((l) => JSON.parse(l) as unknown)).toEqual([
      { time: '2026-12-28T10:00:00.000Z', level: 'warn', context: 'Scheduler', msg: 'Careful' },
    ]);
  });

  it('checks LOG_LEVEL', () => {
    expect(loadLogLevel({})).toBe('log');
    expect(loadLogLevel({ LOG_LEVEL: 'debug' })).toBe('debug');
    expect(() => loadLogLevel({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});
