import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [InvoicesModule, BillsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
