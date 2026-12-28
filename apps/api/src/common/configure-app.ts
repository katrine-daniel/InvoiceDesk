import type { INestApplication, LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DOCS_PATH } from '../swagger';
import { AllExceptionsFilter } from './http-exception.filter';
import { requestLogger } from './logging';
import { rateLimiter, securityHeaders, type RateLimitConfig } from './security';

export interface AppSetup {
  logger: LoggerService;
  rateLimit: RateLimitConfig;
  /** Set when the API runs behind a proxy (TRUST_PROXY), so rate limits use the client's IP. */
  trustProxy?: number;
}

/** Middleware, error filter and prefix shared by main.ts and the tests. */
export function configureApp(app: INestApplication, setup: AppSetup): void {
  const express = app as NestExpressApplication;
  express.disable('x-powered-by');
  if (setup.trustProxy) express.set('trust proxy', setup.trustProxy);
  app.use(requestLogger(setup.logger));
  app.use(securityHeaders(`/${DOCS_PATH}`));
  app.use(rateLimiter(setup.rateLimit));
  app.useGlobalFilters(new AllExceptionsFilter(setup.logger));
  app.setGlobalPrefix('api');
}
