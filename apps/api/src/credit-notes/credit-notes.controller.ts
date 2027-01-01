import { createCreditNoteSchema, todayIn, type AuthUser, type CreateCreditNoteInput } from '@invoicedesk/shared';
import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CreditNotesService } from './credit-notes.service';

const RESULT =
  '`{ invoiceId, invoiceNumber, status, total, credited, amountPaid, balanceDue, creditNotes[] }`, amounts in paise';

@ApiTags('credit notes')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@ApiNotFoundResponse({ description: 'No such invoice in this business' })
@Controller('invoices/:invoiceId/credit-notes')
export class CreditNotesController {
  constructor(@Inject(CreditNotesService) private readonly creditNotes: CreditNotesService) {}

  @Get()
  @ApiOperation({ summary: 'Credit notes of an invoice, oldest first, with the GST on each line' })
  @ApiOkResponse({ description: RESULT })
  list(@CurrentUser() user: AuthUser, @Param('invoiceId') invoiceId: string) {
    return this.creditNotes.list(user.businessId, invoiceId, todayIn());
  }

  @Post()
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Issue a credit note against a sent invoice (owner or accountant)',
    description:
      'Each line is a taxable amount (paise) at one of the invoice’s GST rates; GST is added as on the invoice. ' +
      'No rate may be credited beyond the invoice’s taxable value at that rate, the whole note may not be more ' +
      'than the balance due, and the date must lie between the invoice date and today. The note is numbered ' +
      'CN-0001 onwards and lowers the balance and the output GST of its month straight away.',
  })
  @ApiBody(openApiBody(createCreditNoteSchema))
  @ApiCreatedResponse({ description: RESULT })
  @ApiBadRequestResponse({ description: 'Invalid fields, a date out of range, a rate not on the invoice or too much' })
  @ApiConflictResponse({ description: 'The invoice is a draft, cancelled or has nothing left owing' })
  @ApiForbiddenResponse({ description: 'Viewers cannot issue credit notes' })
  issue(
    @CurrentUser() user: AuthUser,
    @Param('invoiceId') invoiceId: string,
    @Body(new ZodValidationPipe(createCreditNoteSchema)) body: CreateCreditNoteInput,
  ) {
    return this.creditNotes.issue(user.businessId, invoiceId, user.id, body, todayIn());
  }
}
