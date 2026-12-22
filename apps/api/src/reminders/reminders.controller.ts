import {
  listRemindersQuerySchema,
  REMINDER_STATUSES,
  reminderRunSchema,
  todayIn,
  type AuthUser,
  type ListRemindersQuery,
  type ReminderRunInput,
} from '@invoicedesk/shared';
import { Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RemindersService } from './reminders.service';

@ApiTags('reminders')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('reminders')
export class RemindersController {
  constructor(@Inject(RemindersService) private readonly reminders: RemindersService) {}

  @Get()
  @ApiOperation({ summary: 'Reminder emails sent, failed or being sent, newest first' })
  @ApiQuery({ name: 'invoiceId', required: false })
  @ApiQuery({ name: 'status', required: false, enum: REMINDER_STATUSES })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`' })
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(listRemindersQuerySchema)) query: ListRemindersQuery,
  ) {
    return this.reminders.list(user.businessId, query);
  }

  @Get('preview')
  @ApiOperation({
    summary: 'Which reminders the daily run would send, and which it would skip and why',
    description:
      'Reminders go out 3 days before the due date, on the due date, and 1, 7, 15 and 30 days after it, then ' +
      'every 30 days while unpaid. Each reminder is sent only once.',
  })
  @ApiQuery({ name: 'today', required: false, description: 'Plan for another day (YYYY-MM-DD)' })
  @ApiOkResponse({ description: 'Planned reminders; `skip` is null for the ones that will be sent' })
  @ApiBadRequestResponse({ description: 'A date that is not YYYY-MM-DD' })
  preview(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(reminderRunSchema)) query: ReminderRunInput) {
    return this.reminders.preview(user.businessId, query.today ?? todayIn());
  }

  @Post('run')
  @HttpCode(200)
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Send today’s due reminders now instead of waiting for the daily run (owner or accountant)',
  })
  @ApiOkResponse({ description: '`{ today, sent, failed, skipped, reminders[] }`' })
  @ApiForbiddenResponse({ description: 'Viewers cannot send reminders' })
  run(@CurrentUser() user: AuthUser) {
    return this.reminders.run(user.businessId, todayIn());
  }
}
