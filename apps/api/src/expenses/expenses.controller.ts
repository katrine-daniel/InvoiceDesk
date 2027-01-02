import {
  createExpenseSchema,
  listExpensesQuerySchema,
  EXPENSE_CATEGORIES,
  updateExpenseSchema,
  type AuthUser,
  type CreateExpenseInput,
  type ListExpensesQuery,
  type UpdateExpenseInput,
} from '@invoicedesk/shared';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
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
import { ExpensesService } from './expenses.service';

/** Money the business spends outside purchase bills. Owners and accountants record it; viewers can only read. */
@ApiTags('expenses')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('expenses')
export class ExpensesController {
  constructor(@Inject(ExpensesService) private readonly expenses: ExpensesService) {}

  @Get()
  @ApiOperation({ summary: 'Expenses, newest first, with the total and category totals of every match' })
  @ApiQuery({ name: 'from', required: false, description: 'Paid on or after (YYYY-MM-DD)' })
  @ApiQuery({ name: 'to', required: false, description: 'Paid on or before (YYYY-MM-DD)' })
  @ApiQuery({ name: 'category', required: false, enum: EXPENSE_CATEGORIES })
  @ApiQuery({ name: 'search', required: false, description: 'Matches the payee or description' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiOkResponse({
    description: '`{ data, page, pageSize, total, totalPages, amount, byCategory }`. Amounts are in paise.',
  })
  @ApiBadRequestResponse({ description: 'A bad date, category or page' })
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listExpensesQuerySchema)) query: ListExpensesQuery) {
    return this.expenses.list(user.businessId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One expense' })
  @ApiNotFoundResponse({ description: 'No such expense in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.expenses.get(user.businessId, id);
  }

  @Post()
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Record an expense (owner or accountant)',
    description: 'The amount paid in paise, including any tax; the date cannot be in the future.',
  })
  @ApiBody(openApiBody(createExpenseSchema))
  @ApiCreatedResponse({ description: 'The new expense' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a date in the future' })
  @ApiForbiddenResponse({ description: 'Viewers cannot record expenses' })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createExpenseSchema)) body: CreateExpenseInput) {
    return this.expenses.create(user.businessId, body);
  }

  @Patch(':id')
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Change an expense (owner or accountant); `null` clears the payee or description' })
  @ApiBody(openApiBody(updateExpenseSchema))
  @ApiOkResponse({ description: 'The updated expense' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a date in the future' })
  @ApiNotFoundResponse({ description: 'No such expense in this business' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateExpenseSchema)) body: UpdateExpenseInput,
  ) {
    return this.expenses.update(user.businessId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Delete an expense (owner or accountant)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such expense in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.expenses.delete(user.businessId, id);
  }
}
