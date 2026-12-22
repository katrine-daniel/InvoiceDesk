import { GST_SALES_STATUSES, gstReportQuerySchema, type AuthUser, type GstReportQuery } from '@invoicedesk/shared';
import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('reports')
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @Get('gst')
  @ApiOperation({
    summary: 'GST report: output tax on sent invoices, input tax on saved bills, and the net tax',
    description:
      'Send `month` (YYYY-MM) or `from` and `to` (YYYY-MM-DD, at most a year). Drafts, cancelled invoices and ' +
      'bills still waiting for review are left out. Amounts are in paise.',
  })
  @ApiQuery({ name: 'month', required: false, example: '2026-12' })
  @ApiQuery({ name: 'from', required: false, example: '2026-04-01' })
  @ApiQuery({ name: 'to', required: false, example: '2027-03-31' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: GST_SALES_STATUSES,
    description: 'Only sales with this payment status',
  })
  @ApiOkResponse({ description: '`{ from, to, sales, purchases, netTax }`' })
  @ApiBadRequestResponse({ description: 'Missing or invalid period, or an unknown status' })
  gst(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(gstReportQuerySchema)) query: GstReportQuery) {
    return this.reports.gst(user.businessId, query);
  }
}
