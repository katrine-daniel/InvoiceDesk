import { createPrismaClient, type PrismaClient } from '@invoicedesk/db';
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';

export const PRISMA = Symbol('PRISMA');

/** One database client for the whole API, closed when the API shuts down. */
@Global()
@Module({
  providers: [{ provide: PRISMA, useFactory: () => createPrismaClient() }],
  exports: [PRISMA],
})
export class PrismaModule implements OnApplicationShutdown {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
