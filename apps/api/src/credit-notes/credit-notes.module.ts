import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { InvoicesModule } from '../invoices/invoices.module';
import { PRISMA } from '../prisma/prisma.module';
import { CREDIT_NOTE_STORE, PrismaCreditNoteStore } from './credit-note-store';
import { CreditNotesController } from './credit-notes.controller';
import { CreditNotesService } from './credit-notes.service';

@Module({
  imports: [InvoicesModule],
  controllers: [CreditNotesController],
  providers: [
    CreditNotesService,
    {
      provide: CREDIT_NOTE_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaCreditNoteStore(prisma),
      inject: [PRISMA],
    },
  ],
})
export class CreditNotesModule {}
