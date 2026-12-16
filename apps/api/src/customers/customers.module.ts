import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { PRISMA } from '../prisma/prisma.module';
import { CUSTOMER_STORE, PrismaCustomerStore } from './customer-store';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  controllers: [CustomersController],
  providers: [
    CustomersService,
    {
      provide: CUSTOMER_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaCustomerStore(prisma),
      inject: [PRISMA],
    },
  ],
  exports: [CUSTOMER_STORE],
})
export class CustomersModule {}
