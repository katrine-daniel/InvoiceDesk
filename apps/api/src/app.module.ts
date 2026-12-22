import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { BillsModule } from './bills/bills.module';
import { BusinessModule } from './business/business.module';
import { CustomersModule } from './customers/customers.module';
import { HealthController } from './health.controller';
import { InvoicesModule } from './invoices/invoices.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [PrismaModule, AuthModule, BusinessModule, UsersModule, CustomersModule, InvoicesModule, BillsModule],
  controllers: [HealthController],
})
export class AppModule {}
