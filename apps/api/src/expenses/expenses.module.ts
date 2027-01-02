import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { PRISMA } from '../prisma/prisma.module';
import { EXPENSE_STORE, PrismaExpenseStore } from './expense-store';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';

@Module({
  controllers: [ExpensesController],
  providers: [
    ExpensesService,
    {
      provide: EXPENSE_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaExpenseStore(prisma),
      inject: [PRISMA],
    },
  ],
  exports: [EXPENSE_STORE],
})
export class ExpensesModule {}
