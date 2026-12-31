import { statementQuerySchema, type AuthUser, type StatementQuery } from '@invoicedesk/shared';
import { Controller, Get, Inject, Param, Query, Res, StreamableFile } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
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
import { download } from './download';
import { statementFileName, statementPdf } from './statement-export';
import { StatementService } from './statement.service';

@ApiTags('customers')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@ApiNotFoundResponse({ description: 'No such customer in this business' })
@ApiBadRequestResponse({ description: 'Only one of from and to, an invalid date, or a range over two years' })
@Controller('customers/:id/statement')
export class StatementController {
  constructor(@Inject(StatementService) private readonly statements: StatementService) {}

  @Get()
  @ApiOperation({
    summary: "A customer's statement: opening balance, invoices and payments with a running balance, closing balance",
    description:
      'Send `from` and `to` (YYYY-MM-DD, at most two years), or neither for the financial year so far. Only sent ' +
      'invoices count. Amounts are in paise; a negative balance means the customer paid in advance.',
  })
  @ApiQuery({ name: 'from', required: false, example: '2026-04-01' })
  @ApiQuery({ name: 'to', required: false, example: '2027-03-31' })
  @ApiOkResponse({
    description:
      '`{ from, to, customer, business, customerDetails, openingBalance, entries[], totalInvoiced, totalReceived, closingBalance }`',
  })
  statement(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(statementQuerySchema)) query: StatementQuery,
  ) {
    return this.statements.statement(user.businessId, id, query);
  }

  @Get('pdf')
  @ApiOperation({ summary: "A customer's statement as a printable A4 PDF" })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The PDF file, sent as an attachment' })
  async pdf(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(statementQuerySchema)) query: StatementQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const statement = await this.statements.statement(user.businessId, id, query);
    return download(res, statementPdf(statement), 'application/pdf', statementFileName(statement));
  }
}
