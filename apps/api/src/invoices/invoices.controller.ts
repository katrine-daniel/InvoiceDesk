import {
  INVOICE_STATUSES,
  isInvoiceStatus,
  isValidISODate,
  todayIn,
  type InvoiceStatus,
  type ISODate,
} from '@invoicedesk/shared';
import { BadRequestException, Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { InvoicesService } from './invoices.service';

const todayQuery = {
  name: 'today',
  required: false,
  description: 'Date to work out due/overdue status against (YYYY-MM-DD). Defaults to today in India.',
  example: '2026-12-10',
} as const;

@ApiTags('invoices')
@Controller('invoices')
export class InvoicesController {
  constructor(@Inject(InvoicesService) private readonly invoices: InvoicesService) {}

  /** GET /invoices?status=overdue&today=2026-12-10 — `today` defaults to the current date in India. */
  @Get()
  @ApiOperation({ summary: 'List invoices with status, GST totals and balance due, newest first' })
  @ApiQuery({ name: 'status', required: false, enum: INVOICE_STATUSES })
  @ApiQuery(todayQuery)
  @ApiOkResponse({ description: 'Array of invoices. Amounts are in paise.' })
  @ApiBadRequestResponse({ description: 'Unknown status or a date that is not YYYY-MM-DD' })
  list(@Query('status') status?: string, @Query('today') today?: string) {
    return this.invoices.list(parseToday(today), parseStatus(status));
  }

  /** GET /invoices/summary — outstanding, overdue and collected totals plus a count per status. */
  @Get('summary')
  @ApiOperation({ summary: 'Dashboard totals: outstanding, overdue and collected (paise) and a count per status' })
  @ApiQuery(todayQuery)
  @ApiOkResponse({ description: 'Totals in paise and invoice counts by status.' })
  @ApiBadRequestResponse({ description: 'A date that is not YYYY-MM-DD' })
  summary(@Query('today') today?: string) {
    return this.invoices.summary(parseToday(today));
  }
}

function parseStatus(value: string | undefined): InvoiceStatus | undefined {
  if (value === undefined || value === '') return undefined;
  if (!isInvoiceStatus(value)) throw new BadRequestException(`status must be one of: ${INVOICE_STATUSES.join(', ')}`);
  return value;
}

function parseToday(value: string | undefined): ISODate {
  if (value === undefined || value === '') return todayIn();
  if (!isValidISODate(value)) throw new BadRequestException('today must be a date written as YYYY-MM-DD');
  return value;
}
