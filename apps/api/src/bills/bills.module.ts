import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { PRISMA } from '../prisma/prisma.module';
import { BILL_STORE, PrismaBillStore } from './bill-store';
import { BillsController } from './bills.controller';
import { BillsService } from './bills.service';
import { PDF_TEXT_READER, UnpdfTextReader } from './pdf-text';

@Module({
  controllers: [BillsController],
  providers: [
    BillsService,
    { provide: BILL_STORE, useFactory: (prisma: PrismaClient) => new PrismaBillStore(prisma), inject: [PRISMA] },
    { provide: PDF_TEXT_READER, useFactory: () => new UnpdfTextReader() },
  ],
  exports: [BILL_STORE],
})
export class BillsModule {}
