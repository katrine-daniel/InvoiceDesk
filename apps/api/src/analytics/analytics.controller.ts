import { analyticsQuerySchema, type AnalyticsQuery, type AuthUser } from '@invoicedesk/shared';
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
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('analytics')
export class AnalyticsController {
  constructor(@Inject(AnalyticsService) private readonly analytics: AnalyticsService) {}

  @Get()
  @ApiOperation({
    summary: 'Dashboard numbers: revenue, outstanding, overdue, monthly cash flow, top overdue customers, activity',
    description:
      'Send `from` and `to` (YYYY-MM-DD, at most a year), or neither for the last 12 months. Revenue counts sent ' +
      'invoices by issue date, money in is payments by payment date, money out is saved bills by bill date. ' +
      'Outstanding, overdue and top overdue customers are as of today. Amounts are in paise.',
  })
  @ApiQuery({ name: 'from', required: false, example: '2026-04-01' })
  @ApiQuery({ name: 'to', required: false, example: '2027-03-31' })
  @ApiOkResponse({
    description: '`{ from, to, today, revenue, outstanding, overdue, cashFlow, topOverdueCustomers, recentActivity }`',
  })
  @ApiBadRequestResponse({ description: 'Only one of from and to, an invalid date, or a range over a year' })
  overview(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(analyticsQuerySchema)) query: AnalyticsQuery) {
    return this.analytics.overview(user.businessId, query);
  }
}
