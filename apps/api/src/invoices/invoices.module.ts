import { createPrismaClient, type PrismaClient } from '@invoicedesk/db';
import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { INVOICE_SOURCE, PRISMA, PrismaInvoiceSource } from './invoice-source';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';

@Module({
  controllers: [InvoicesController],
  providers: [
    InvoicesService,
    { provide: PRISMA, useFactory: () => createPrismaClient() },
    {
      provide: INVOICE_SOURCE,
      useFactory: (prisma: PrismaClient) => new PrismaInvoiceSource(prisma),
      inject: [PRISMA],
    },
  ],
})
export class InvoicesModule implements OnApplicationShutdown {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
