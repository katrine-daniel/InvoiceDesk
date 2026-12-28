import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './common/configure-app';
import { JsonLogger, loadLogLevel } from './common/logging';
import { loadRateLimitConfig } from './common/security';
import { DOCS_PATH, setupSwagger } from './swagger';

async function bootstrap(): Promise<void> {
  const logger = new JsonLogger(loadLogLevel());
  const trustProxy = process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : undefined;
  if (trustProxy !== undefined && (!Number.isInteger(trustProxy) || trustProxy < 0))
    throw new Error('TRUST_PROXY must be the number of proxies in front of the API (for example 1).');
  const app = await NestFactory.create(AppModule, { logger });
  configureApp(app, { logger, rateLimit: loadRateLimitConfig(), trustProxy });
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' });
  app.enableShutdownHooks();
  setupSwagger(app);
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  logger.log({ msg: 'InvoiceDesk API listening', port, api: '/api', docs: `/${DOCS_PATH}` }, 'Bootstrap');
}

void bootstrap();
