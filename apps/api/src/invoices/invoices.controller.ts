import {
  createInvoiceSchema,
  INVOICE_SORTS,
  INVOICE_STATUSES,
  isValidISODate,
  listInvoicesQuerySchema,
  todayIn,
  updateInvoiceSchema,
  type AuthUser,
  type CreateInvoiceInput,
  type ISODate,
  type ListInvoicesQuery,
  type UpdateInvoiceInput,
} from '@invoicedesk/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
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
import { InvoicesService } from './invoices.service';

const todayQuery = {
  name: 'today',
  required: false,
  description: 'Date to work out due/overdue status against (YYYY-MM-DD). Defaults to today in India.',
  example: '2026-12-10',
} as const;

const WRITERS = ['owner', 'accountant'] as const;

@ApiTags('invoices')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('invoices')
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}

  /** GET /invoices?status=overdue&search=sharma&page=2 — the signed-in user's business only. */
  @Get()
  @ApiOperation({ summary: 'Search, filter, sort and page through invoices, with status, GST totals and balance' })
  @ApiQuery({ name: 'status', required: false, enum: INVOICE_STATUSES })
  @ApiQuery({ name: 'search', required: false, description: 'Matches the invoice number or customer name' })
  @ApiQuery({ name: 'customerId', required: false })
  @ApiQuery({ name: 'from', required: false, description: 'Invoice date from (YYYY-MM-DD, inclusive)' })
  @ApiQuery({ name: 'to', required: false, description: 'Invoice date to (YYYY-MM-DD, inclusive)' })
  @ApiQuery({ name: 'sort', required: false, enum: INVOICE_SORTS })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiQuery(todayQuery)
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`. Amounts are in paise.' })
  @ApiBadRequestResponse({ description: 'Unknown status or sort, a bad date, or a page out of range' })
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listInvoicesQuerySchema)) query: ListInvoicesQuery) {
    return this.invoices.list(user.businessId, query.today ?? todayIn(), query);
  }

  /** GET /invoices/summary — outstanding, overdue and collected totals plus a count per status. */
  @Get('summary')
  @ApiOperation({ summary: 'Dashboard totals: outstanding, overdue and collected (paise) and a count per status' })
  @ApiQuery(todayQuery)
  @ApiOkResponse({ description: 'Totals in paise and invoice counts by status.' })
  @ApiBadRequestResponse({ description: 'A date that is not YYYY-MM-DD' })
  summary(@CurrentUser() user: AuthUser, @Query('today') today?: string) {
    return this.invoices.summary(user.businessId, parseToday(today));
  }

  @Get(':id')
  @ApiOperation({ summary: 'One invoice with its customer, items (each with its tax), payments and totals' })
  @ApiQuery(todayQuery)
  @ApiNotFoundResponse({ description: 'No such invoice in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('today') today?: string) {
    return this.invoices.get(user.businessId, id, parseToday(today));
  }

  @Post()
  @Roles(...WRITERS)
  @ApiOperation({
    summary: 'Create a draft invoice (owner or accountant)',
    description:
      'The API gives it the next invoice number of the business and works out CGST + SGST or IGST from the ' +
      'customer’s state. Unit prices and discounts are in paise; quantities allow three decimals.',
  })
  @ApiBody(openApiBody(createInvoiceSchema))
  @ApiCreatedResponse({ description: 'The new invoice, as GET /invoices/:id returns it' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a customer of another business' })
  @ApiForbiddenResponse({ description: 'Viewers cannot create invoices' })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createInvoiceSchema)) body: CreateInvoiceInput) {
    return this.invoices.create(user.businessId, body, todayIn());
  }

  @Patch(':id')
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Change a draft (owner or accountant); `items` replaces every item' })
  @ApiBody(openApiBody(updateInvoiceSchema))
  @ApiOkResponse({ description: 'The updated invoice' })
  @ApiConflictResponse({ description: 'The invoice is not a draft any more' })
  @ApiNotFoundResponse({ description: 'No such invoice in this business' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateInvoiceSchema)) body: UpdateInvoiceInput,
  ) {
    return this.invoices.update(user.businessId, id, body, todayIn());
  }

  @Post(':id/send')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Mark a draft as sent: it becomes final and is owed (owner or accountant)' })
  @ApiOkResponse({ description: 'The sent invoice' })
  @ApiConflictResponse({ description: 'Only drafts can be sent' })
  send(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.invoices.send(user.businessId, id, todayIn());
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Cancel a draft or sent invoice without payments (owner or accountant)' })
  @ApiOkResponse({ description: 'The cancelled invoice' })
  @ApiConflictResponse({ description: 'Already cancelled, or payments are recorded against it' })
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.invoices.cancel(user.businessId, id, todayIn());
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Delete a draft (owner or accountant); sent invoices are cancelled instead' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiConflictResponse({ description: 'The invoice is not a draft' })
  @ApiNotFoundResponse({ description: 'No such invoice in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.invoices.delete(user.businessId, id, todayIn());
  }
}

function parseToday(value: string | undefined): ISODate {
  if (value === undefined || value === '') return todayIn();
  if (!isValidISODate(value)) throw new BadRequestException('today must be a date written as YYYY-MM-DD');
  return value;
}
