import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { PRISMA } from '../prisma/prisma.module';
import { PrismaRecurringStore, RECURRING_STORE } from './recurring-store';
import { RecurringController } from './recurring.controller';
import { RecurringService } from './recurring.service';

@Module({
  imports: [CustomersModule],
  controllers: [RecurringController],
  providers: [
    RecurringService,
    {
      provide: RECURRING_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaRecurringStore(prisma),
      inject: [PRISMA],
    },
  ],
  exports: [RecurringService],
})
export class RecurringModule {}
