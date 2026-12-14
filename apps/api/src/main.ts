import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DOCS_PATH, setupSwagger } from './swagger';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' });
  app.enableShutdownHooks();
  setupSwagger(app);
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`InvoiceDesk API listening on http://localhost:${port}/api (docs at /${DOCS_PATH})`);
}

void bootstrap();
