import {
  createRecurringSchema,
  listRecurringQuerySchema,
  RECURRING_STATUSES,
  todayIn,
  updateRecurringSchema,
  type AuthUser,
  type CreateRecurringInput,
  type ListRecurringQuery,
  type UpdateRecurringInput,
} from '@invoicedesk/shared';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RecurringService } from './recurring.service';

const WRITERS = ['owner', 'accountant'] as const;
const DETAIL = 'The schedule, as GET /recurring-invoices/:id returns it';

@ApiTags('recurring invoices')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('recurring-invoices')
export class RecurringController {
  constructor(@Inject(RecurringService) private readonly recurring: RecurringService) {}

  @Get()
  @ApiOperation({ summary: 'Recurring invoice schedules, active first and soonest next, with each invoice’s totals' })
  @ApiQuery({ name: 'status', required: false, enum: RECURRING_STATUSES })
  @ApiQuery({ name: 'search', required: false, description: 'Matches the customer name' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`. Amounts are in paise.' })
  @ApiBadRequestResponse({ description: 'Unknown status or a page out of range' })
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(listRecurringQuerySchema)) query: ListRecurringQuery,
  ) {
    return this.recurring.list(user.businessId, query);
  }

  @Post('generate')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({
    summary: 'Write the draft invoices every active schedule owes by today (owner or accountant)',
    description:
      'The daily jobs do the same each morning when they are turned on. Running it twice writes nothing new.',
  })
  @ApiOkResponse({ description: '`{ schedules, invoiceIds }`: how many schedules ran and the new drafts' })
  @ApiForbiddenResponse({ description: 'Viewers cannot generate invoices' })
  generateDue(@CurrentUser() user: AuthUser) {
    return this.recurring.generateDue(user.businessId, todayIn());
  }

  @Get(':id')
  @ApiOperation({ summary: 'One schedule with its items, the next six invoices and the invoices it wrote' })
  @ApiNotFoundResponse({ description: 'No such schedule in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.recurring.get(user.businessId, id);
  }

  @Post()
  @Roles(...WRITERS)
  @ApiOperation({
    summary: 'Create a recurring invoice schedule (owner or accountant)',
    description:
      'Every week, month, quarter or year from the start date (a day a month lacks becomes its last day), until ' +
      'the optional end date. Each date becomes one draft invoice due `dueInDays` later (15 by default). Items ' +
      'are written as on an invoice: prices and discounts in paise.',
  })
  @ApiBody(openApiBody(createRecurringSchema))
  @ApiCreatedResponse({ description: DETAIL })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a customer of another business' })
  @ApiForbiddenResponse({ description: 'Viewers cannot create schedules' })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createRecurringSchema)) body: CreateRecurringInput,
  ) {
    return this.recurring.create(user.businessId, body);
  }

  @Patch(':id')
  @Roles(...WRITERS)
  @ApiOperation({
    summary: 'Change a schedule (owner or accountant); `items` replaces every item',
    description: 'Dates that already have an invoice are not written again, whatever the new schedule.',
  })
  @ApiBody(openApiBody(updateRecurringSchema))
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'The schedule ran while the change was being made' })
  @ApiNotFoundResponse({ description: 'No such schedule in this business' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateRecurringSchema)) body: UpdateRecurringInput,
  ) {
    return this.recurring.update(user.businessId, id, body);
  }

  @Post(':id/pause')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Pause a schedule (owner or accountant)' })
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'Already paused, or finished' })
  pause(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.recurring.pause(user.businessId, id);
  }

  @Post(':id/resume')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Resume a paused schedule from today; dates missed while paused are skipped' })
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'Not paused, or finished' })
  resume(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.recurring.resume(user.businessId, id, todayIn());
  }

  @Post(':id/generate')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Write the draft invoices this schedule owes by today (owner or accountant)' })
  @ApiOkResponse({ description: '`{ invoiceIds }` of the new drafts, oldest first; empty when nothing is due' })
  @ApiConflictResponse({ description: 'Paused or finished, or another run got there first' })
  generate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.recurring.generate(user.businessId, id, todayIn());
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Delete a schedule (owner or accountant); the invoices it wrote stay' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such schedule in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.recurring.delete(user.businessId, id);
  }
}
