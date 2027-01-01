import {
  createQuotationSchema,
  isValidISODate,
  listQuotationsQuerySchema,
  QUOTATION_STATUSES,
  todayIn,
  updateQuotationSchema,
  type AuthUser,
  type CreateQuotationInput,
  type ISODate,
  type ListQuotationsQuery,
  type UpdateQuotationInput,
} from '@invoicedesk/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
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
  ApiProduces,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { download } from '../reports/download';
import { quotationFileName, quotationPdf } from './quotation-export';
import { QuotationsService } from './quotations.service';

const WRITERS = ['owner', 'accountant'] as const;
const DETAIL = 'The quotation, as GET /quotations/:id returns it';

@ApiTags('quotations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('quotations')
export class QuotationsController {
  constructor(
    @Inject(QuotationsService) private readonly quotations: QuotationsService,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Quotations, newest first, with status (expired once past validity) and GST totals' })
  @ApiQuery({ name: 'status', required: false, enum: QUOTATION_STATUSES })
  @ApiQuery({ name: 'search', required: false, description: 'Matches the quotation number or customer name' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`. Amounts are in paise.' })
  @ApiBadRequestResponse({ description: 'Unknown status or a page out of range' })
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(listQuotationsQuerySchema)) query: ListQuotationsQuery,
  ) {
    return this.quotations.list(user.businessId, todayIn(), query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One quotation with its customer, items (each with its tax) and totals' })
  @ApiQuery({ name: 'today', required: false, description: 'Date to work out expiry against (YYYY-MM-DD)' })
  @ApiNotFoundResponse({ description: 'No such quotation in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('today') today?: string) {
    return this.quotations.get(user.businessId, id, parseToday(today));
  }

  @Get(':id/pdf')
  @ApiOperation({ summary: 'The quotation as a printable A4 PDF' })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'A PDF attachment named after the quotation number' })
  @ApiNotFoundResponse({ description: 'No such quotation in this business' })
  async pdf(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const [quotation, business] = await Promise.all([
      this.quotations.get(user.businessId, id, todayIn()),
      this.accounts.getBusiness(user.businessId),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    return download(res, quotationPdf(quotation, business), 'application/pdf', quotationFileName(quotation));
  }

  @Post()
  @Roles(...WRITERS)
  @ApiOperation({
    summary: 'Create a draft quotation (owner or accountant)',
    description:
      'The API gives it the next quotation number (QUO-0001 onwards) and works out CGST + SGST or IGST from the ' +
      'customer’s state. Items are written as on an invoice: prices and discounts in paise.',
  })
  @ApiBody(openApiBody(createQuotationSchema))
  @ApiCreatedResponse({ description: DETAIL })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a customer of another business' })
  @ApiForbiddenResponse({ description: 'Viewers cannot create quotations' })
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createQuotationSchema)) body: CreateQuotationInput,
  ) {
    return this.quotations.create(user.businessId, body, todayIn());
  }

  @Patch(':id')
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Change a draft quotation (owner or accountant); `items` replaces every item' })
  @ApiBody(openApiBody(updateQuotationSchema))
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'The quotation is not a draft any more' })
  @ApiNotFoundResponse({ description: 'No such quotation in this business' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateQuotationSchema)) body: UpdateQuotationInput,
  ) {
    return this.quotations.update(user.businessId, id, body, todayIn());
  }

  @Post(':id/send')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Mark a draft quotation as sent (owner or accountant)' })
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'Only drafts can be sent' })
  send(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quotations.transition(user.businessId, id, 'send', todayIn());
  }

  @Post(':id/accept')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Record that the customer accepted a sent quotation (owner or accountant)' })
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'The quotation is not sent, or it has expired' })
  accept(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quotations.transition(user.businessId, id, 'accept', todayIn());
  }

  @Post(':id/decline')
  @HttpCode(200)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Record that the customer declined a sent quotation (owner or accountant)' })
  @ApiOkResponse({ description: DETAIL })
  @ApiConflictResponse({ description: 'The quotation is not sent' })
  decline(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quotations.transition(user.businessId, id, 'decline', todayIn());
  }

  @Post(':id/convert')
  @HttpCode(201)
  @Roles(...WRITERS)
  @ApiOperation({
    summary: 'Turn a sent or accepted quotation into a draft invoice (owner or accountant)',
    description:
      'The invoice gets the quotation’s customer, items and notes, today’s date and a due date 15 days later. ' +
      'A quotation is converted once; a sent quotation past its validity cannot be converted.',
  })
  @ApiCreatedResponse({ description: '`{ invoiceId }` of the new draft invoice' })
  @ApiConflictResponse({ description: 'A draft, declined, expired or already converted quotation' })
  convert(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.quotations.convert(user.businessId, id, todayIn());
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles(...WRITERS)
  @ApiOperation({ summary: 'Delete a draft quotation (owner or accountant)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiConflictResponse({ description: 'The quotation is not a draft' })
  @ApiNotFoundResponse({ description: 'No such quotation in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.quotations.delete(user.businessId, id, todayIn());
  }
}

function parseToday(value: string | undefined): ISODate {
  if (value === undefined || value === '') return todayIn();
  if (!isValidISODate(value)) throw new BadRequestException('today must be a date written as YYYY-MM-DD');
  return value;
}
