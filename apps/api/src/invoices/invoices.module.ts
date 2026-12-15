import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { PRISMA } from '../prisma/prisma.module';
import { INVOICE_SOURCE, PrismaInvoiceSource } from './invoice-source';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';

@Module({
  controllers: [InvoicesController],
  providers: [
    InvoicesService,
    {
      provide: INVOICE_SOURCE,
      useFactory: (prisma: PrismaClient) => new PrismaInvoiceSource(prisma),
      inject: [PRISMA],
    },
  ],
})
export class InvoicesModule {}
