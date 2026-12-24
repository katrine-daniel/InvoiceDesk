import {
  bankTransactionsQuerySchema,
  MAX_BANK_CSV_BYTES,
  type AuthUser,
  type BankTransactionsQuery,
} from '@invoicedesk/shared';
import { Controller, Get, Inject, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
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
  @ApiOkResponse({ description: '`{ id, importId, date, description, reference, amount }[]`, amounts in paise' })
  @ApiBadRequestResponse({ description: 'Invalid dates, or from after to' })
  listTransactions(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(bankTransactionsQuerySchema)) query: BankTransactionsQuery,
  ) {
    return this.bank.listTransactions(user.businessId, query);
  }
}
