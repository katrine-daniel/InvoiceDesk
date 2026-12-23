import { GST_SALES_STATUSES, gstReportQuerySchema, type AuthUser, type GstReportQuery } from '@invoicedesk/shared';
import { Controller, Get, Inject, Query, Res, StreamableFile } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { gstReportFileName, gstReportPdf, gstReportXlsx } from './gst-export';
import { ReportsService } from './reports.service';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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

  @Get('gst/xlsx')
  @ApiOperation({ summary: 'GST report as an Excel workbook (summary, sales and purchases sheets)' })
  @ApiQuery({ name: 'month', required: false, example: '2026-12' })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'status', required: false, enum: GST_SALES_STATUSES })
  @ApiProduces(XLSX_TYPE)
  @ApiOkResponse({ description: 'The .xlsx file, sent as an attachment' })
  @ApiBadRequestResponse({ description: 'Missing or invalid period, or an unknown status' })
  async gstXlsx(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(gstReportQuerySchema)) query: GstReportQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const report = await this.reports.gst(user.businessId, query);
    return download(res, gstReportXlsx(report, query.status), XLSX_TYPE, gstReportFileName(report, 'xlsx'));
  }

  @Get('gst/pdf')
  @ApiOperation({ summary: 'GST report as a printable A4 PDF' })
  @ApiQuery({ name: 'month', required: false, example: '2026-12' })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'status', required: false, enum: GST_SALES_STATUSES })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The PDF file, sent as an attachment' })
  @ApiBadRequestResponse({ description: 'Missing or invalid period, or an unknown status' })
  async gstPdf(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(gstReportQuerySchema)) query: GstReportQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const report = await this.reports.gst(user.businessId, query);
    return download(res, gstReportPdf(report, query.status), 'application/pdf', gstReportFileName(report, 'pdf'));
  }
}

function download(res: Response, body: Buffer, type: string, fileName: string): StreamableFile {
  res.setHeader('Cache-Control', 'private, no-store');
  return new StreamableFile(body, { type, disposition: `attachment; filename="${fileName}"`, length: body.length });
}
