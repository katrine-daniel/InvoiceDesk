import { recordPaymentSchema, todayIn, type AuthUser, type RecordPaymentInput } from '@invoicedesk/shared';
import { Body, Controller, Delete, Get, Inject, Param, Post } from '@nestjs/common';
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
import { PaymentsService } from './payments.service';

const HISTORY =
  '`{ invoiceId, invoiceNumber, status, total, credited, amountPaid, balanceDue, payments[] }`, amounts in paise';

@ApiTags('payments')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@ApiNotFoundResponse({ description: 'No such invoice (or payment) in this business' })
@Controller('invoices/:invoiceId/payments')
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Get()
  @ApiOperation({ summary: 'Payment history of an invoice, oldest first, with the balance left after each payment' })
  @ApiOkResponse({ description: HISTORY })
  list(@CurrentUser() user: AuthUser, @Param('invoiceId') invoiceId: string) {
    return this.payments.history(user.businessId, invoiceId, todayIn());
  }

  @Post()
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Record a full or part payment of a sent invoice (owner or accountant)',
    description:
      'The amount (paise) may not be more than the balance due, and the date must lie between the invoice ' +
      'date and today. The invoice becomes partially paid or paid straight away.',
  })
  @ApiBody(openApiBody(recordPaymentSchema))
  @ApiCreatedResponse({ description: HISTORY })
  @ApiBadRequestResponse({ description: 'Invalid fields, a date out of range or more than the balance due' })
  @ApiConflictResponse({ description: 'The invoice is a draft, cancelled or already paid' })
  @ApiForbiddenResponse({ description: 'Viewers cannot record payments' })
  record(
    @CurrentUser() user: AuthUser,
    @Param('invoiceId') invoiceId: string,
    @Body(new ZodValidationPipe(recordPaymentSchema)) body: RecordPaymentInput,
  ) {
    return this.payments.record(user.businessId, invoiceId, user.id, body, todayIn());
  }

  @Delete(':paymentId')
  @Roles('owner')
  @ApiOperation({ summary: 'Remove a payment recorded by mistake (owner only)' })
  @ApiOkResponse({ description: HISTORY })
  @ApiForbiddenResponse({ description: 'Only the owner can remove payments' })
  remove(@CurrentUser() user: AuthUser, @Param('invoiceId') invoiceId: string, @Param('paymentId') paymentId: string) {
    return this.payments.delete(user.businessId, invoiceId, paymentId, todayIn());
  }
}
