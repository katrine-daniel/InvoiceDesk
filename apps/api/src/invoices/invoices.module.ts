import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { PRISMA } from '../prisma/prisma.module';
import { INVOICE_STORE, PrismaInvoiceStore } from './invoice-store';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';

@Module({
  imports: [CustomersModule],
  controllers: [InvoicesController],
  providers: [
    InvoicesService,
    {
      provide: INVOICE_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaInvoiceStore(prisma),
      inject: [PRISMA],
    },
  ],
  exports: [INVOICE_STORE],
})
export class InvoicesModule {}
