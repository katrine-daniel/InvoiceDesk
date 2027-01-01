import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { PRISMA } from '../prisma/prisma.module';
import { PrismaQuotationStore, QUOTATION_STORE } from './quotation-store';
import { QuotationsController } from './quotations.controller';
import { QuotationsService } from './quotations.service';

@Module({
  imports: [CustomersModule],
  controllers: [QuotationsController],
  providers: [
    QuotationsService,
    {
      provide: QUOTATION_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaQuotationStore(prisma),
      inject: [PRISMA],
    },
  ],
})
export class QuotationsModule {}
