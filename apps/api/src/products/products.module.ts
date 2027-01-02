import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { PRISMA } from '../prisma/prisma.module';
import { PRODUCT_STORE, PrismaProductStore } from './product-store';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController],
  providers: [
    ProductsService,
    {
      provide: PRODUCT_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaProductStore(prisma),
      inject: [PRISMA],
    },
  ],
})
export class ProductsModule {}
