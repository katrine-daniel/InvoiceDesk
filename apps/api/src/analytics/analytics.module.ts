import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [InvoicesModule, BillsModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}
