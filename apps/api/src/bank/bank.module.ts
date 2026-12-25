import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { InvoicesModule } from '../invoices/invoices.module';
import { PaymentsModule } from '../payments/payments.module';
import { PRISMA } from '../prisma/prisma.module';
import { BANK_STORE, PrismaBankStore } from './bank-store';
import { BankController } from './bank.controller';
import { BankService } from './bank.service';

@Module({
  imports: [InvoicesModule, PaymentsModule],
  controllers: [BankController],
  providers: [
    BankService,
    {
      provide: BANK_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaBankStore(prisma),
      inject: [PRISMA],
    },
  ],
})
export class BankModule {}
