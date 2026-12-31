import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module';
import { CustomersModule } from '../customers/customers.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { StatementController } from './statement.controller';
import { StatementService } from './statement.service';

@Module({
  imports: [InvoicesModule, BillsModule, CustomersModule],
  controllers: [ReportsController, StatementController],
  providers: [ReportsService, StatementService],
})
export class ReportsModule {}
