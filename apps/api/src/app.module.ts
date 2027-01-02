import { Module } from '@nestjs/common';
import { AnalyticsModule } from './analytics/analytics.module';
import { AuthModule } from './auth/auth.module';
import { BankModule } from './bank/bank.module';
import { BillsModule } from './bills/bills.module';
import { BusinessModule } from './business/business.module';
import { CreditNotesModule } from './credit-notes/credit-notes.module';
import { CustomersModule } from './customers/customers.module';
import { HealthController } from './health.controller';
import { InvoicesModule } from './invoices/invoices.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { ExpensesModule } from './expenses/expenses.module';
import { ProductsModule } from './products/products.module';
import { QuotationsModule } from './quotations/quotations.module';
import { RecurringModule } from './recurring/recurring.module';
import { RemindersModule } from './reminders/reminders.module';
import { ReportsModule } from './reports/reports.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    BusinessModule,
    UsersModule,
    CustomersModule,
    InvoicesModule,
    PaymentsModule,
    CreditNotesModule,
    QuotationsModule,
    ProductsModule,
    ExpensesModule,
    RecurringModule,
    BillsModule,
    RemindersModule,
    ReportsModule,
    BankModule,
    AnalyticsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
