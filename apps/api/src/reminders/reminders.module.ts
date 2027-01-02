import type { PrismaClient } from '@invoicedesk/db';
import { Module } from '@nestjs/common';
import { PRISMA } from '../prisma/prisma.module';
import { RecurringModule } from '../recurring/recurring.module';
import { createMailer, loadMailConfig, MAILER } from './mailer';
import { PrismaReminderStore, REMINDER_STORE } from './reminder-store';
import { RemindersController } from './reminders.controller';
import { RemindersService } from './reminders.service';
import { DailyJobs, loadSchedulerConfig, SCHEDULER_CONFIG } from './scheduler';

@Module({
  imports: [RecurringModule],
  controllers: [RemindersController],
  providers: [
    RemindersService,
    DailyJobs,
    { provide: MAILER, useFactory: () => createMailer(loadMailConfig()) },
    { provide: SCHEDULER_CONFIG, useFactory: () => loadSchedulerConfig() },
    {
      provide: REMINDER_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaReminderStore(prisma),
      inject: [PRISMA],
    },
  ],
})
export class RemindersModule {}
