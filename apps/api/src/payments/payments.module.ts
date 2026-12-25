import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { InvoicesModule } from '../invoices/invoices.module';
import { PRISMA } from '../prisma/prisma.module';
import { PAYMENT_STORE, PrismaPaymentStore } from './payment-store';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [InvoicesModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    {
      provide: PAYMENT_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaPaymentStore(prisma),
      inject: [PRISMA],
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
