import {
  bankTransactionsQuerySchema,
  confirmMatchSchema,
  MAX_BANK_CSV_BYTES,
  todayIn,
  type AuthUser,
  type BankTransactionsQuery,
  type ConfirmMatchInput,
} from '@invoicedesk/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { BankService, type UploadedCsv } from './bank.service';
import { CsvUploadInterceptor } from './csv-upload.interceptor';

const CSV_BODY = {
  schema: {
    type: 'object',
    required: ['file'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: `Bank statement CSV, at most ${MAX_BANK_CSV_BYTES} bytes`,
      },
    },
  },
};
const PREVIEW =
  '`{ fileName, lines[], repeatedRows[], summary }`; each line has `row, date, description, reference, ' +
  'amount` (signed paise, money in positive), `fingerprint` and `duplicate`';
const FILE_ERRORS =
  'No file, an empty file, or invalid rows: `rows[]` lists `{ row, message }` and nothing is imported';

@ApiTags('bank')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('bank')
export class BankController {
  constructor(@Inject(BankService) private readonly bank: BankService) {}

  @Post('imports/preview')
  @Roles('owner', 'accountant')
  @UseInterceptors(CsvUploadInterceptor)
  @ApiOperation({
    summary: 'Check a bank statement CSV without storing it (owner or accountant)',
    description:
      'Finds the header row (Date, Description/Narration, Amount or Credit/Debit, optional Reference), reads ' +
      'every line and marks lines an earlier upload already stored as `duplicate`.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(CSV_BODY)
  @ApiCreatedResponse({ description: PREVIEW })
  @ApiBadRequestResponse({ description: FILE_ERRORS })
  @ApiPayloadTooLargeResponse({ description: 'Larger than 2 MB' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a text file (for example an Excel workbook)' })
  @ApiForbiddenResponse({ description: 'Viewers cannot upload bank statements' })
  preview(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedCsv | undefined) {
    return this.bank.preview(user.businessId, file);
  }

  @Post('imports')
  @Roles('owner', 'accountant')
  @UseInterceptors(CsvUploadInterceptor)
  @ApiOperation({
    summary: 'Import a bank statement CSV (owner or accountant)',
    description:
      'Stores the lines that are new; lines already stored by an earlier upload are skipped, so overlapping ' +
      'statements can be uploaded safely. A file with any invalid row is refused as a whole.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody(CSV_BODY)
  @ApiCreatedResponse({ description: `${PREVIEW}, plus \`import\` (the stored upload)` })
  @ApiBadRequestResponse({ description: FILE_ERRORS })
  @ApiPayloadTooLargeResponse({ description: 'Larger than 2 MB' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a text file (for example an Excel workbook)' })
  @ApiForbiddenResponse({ description: 'Viewers cannot upload bank statements' })
  import(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedCsv | undefined) {
    return this.bank.import(user, file);
  }

  @Get('imports')
  @ApiOperation({ summary: 'The last 100 bank statement uploads, newest first' })
  @ApiOkResponse({ description: '`{ id, fileName, lineCount, duplicateCount, uploadedBy, createdAt }[]`' })
  listImports(@CurrentUser() user: AuthUser) {
    return this.bank.listImports(user.businessId);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Stored bank lines, newest first (at most 1000), optionally between two dates' })
  @ApiQuery({ name: 'from', required: false, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'to', required: false, description: 'YYYY-MM-DD' })
  @ApiOkResponse({
    description:
      '`{ id, importId, date, description, reference, amount, match }[]`, amounts in paise; `match` is ' +
      '`{ paymentId, invoiceId, invoiceNumber }` or null',
  })
  @ApiBadRequestResponse({ description: 'Invalid dates, or from after to' })
  listTransactions(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(bankTransactionsQuerySchema)) query: BankTransactionsQuery,
  ) {
    return this.bank.listTransactions(user.businessId, query);
  }

  @Get('transactions/unmatched')
  @ApiOperation({
    summary: 'Money received that is not matched to an invoice yet, with suggested invoices',
    description:
      'Each line has `suggestions[]` (at most 3, best first): `{ invoiceId, invoiceNumber, customerName, ' +
      'balanceDue, score, reasons[] }`. Suggestions use the invoice number in the description or reference, ' +
      'the amount against the balance due, the customer name and the date. Nothing is paid until a match is confirmed.',
  })
  @ApiOkResponse({ description: 'The transactions as in GET /bank/transactions, plus `suggestions`' })
  unmatched(@CurrentUser() user: AuthUser) {
    return this.bank.unmatched(user.businessId);
  }

  @Post('transactions/:id/match')
  @HttpCode(200)
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Confirm which invoice a bank line pays (owner or accountant)',
    description:
      "Records a bank transfer payment for the line's date, amount and reference; the invoice becomes partially " +
      'paid or paid straight away. The same payment rules apply as for POST /invoices/:id/payments.',
  })
  @ApiBody(openApiBody(confirmMatchSchema))
  @ApiOkResponse({ description: "The invoice's payment history and status after the payment" })
  @ApiBadRequestResponse({
    description: 'Money paid out, a date before the invoice date, or more than the balance due',
  })
  @ApiNotFoundResponse({ description: 'No such bank line or invoice in this business' })
  @ApiConflictResponse({
    description: 'The line is already matched, or the invoice is not open (draft, cancelled, paid)',
  })
  @ApiForbiddenResponse({ description: 'Viewers cannot match bank lines' })
  match(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(confirmMatchSchema)) body: ConfirmMatchInput,
  ) {
    return this.bank.match(user, id, body, todayIn());
  }

  @Delete('transactions/:id/match')
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Undo a confirmed match (owner or accountant)',
    description: 'Deletes the payment the match recorded; the invoice balance goes back up.',
  })
  @ApiOkResponse({ description: "The invoice's payment history and status after the payment is removed" })
  @ApiNotFoundResponse({ description: 'No such bank line in this business' })
  @ApiConflictResponse({ description: 'The line is not matched' })
  @ApiForbiddenResponse({ description: 'Viewers cannot change matches' })
  unmatch(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bank.unmatch(user.businessId, id, todayIn());
  }
}
