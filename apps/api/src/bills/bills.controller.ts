import {
  listBillsQuerySchema,
  MAX_BILL_FILE_BYTES,
  saveBillSchema,
  type AuthUser,
  type ListBillsQuery,
  type SaveBillInput,
} from '@invoicedesk/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { BillsService, type UploadedFile as UploadedPdf } from './bills.service';
import { PdfUploadInterceptor } from './pdf-upload.interceptor';

/** Vendor bills uploaded as PDF. Owners and accountants upload and save; viewers can only read. */
@ApiTags('bills')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('bills')
export class BillsController {
  constructor(@Inject(BillsService) private readonly bills: BillsService) {}

  @Get()
  @ApiOperation({ summary: 'List bills, newest first, with status filter, search and pagination' })
  @ApiQuery({ name: 'status', required: false, enum: ['needs_review', 'saved'] })
  @ApiQuery({ name: 'search', required: false, description: 'Matches vendor, GSTIN, bill number or file name' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`' })
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listBillsQuerySchema)) query: ListBillsQuery) {
    return this.bills.list(user.businessId, query);
  }

  @Post('upload')
  @Roles('owner', 'accountant')
  @UseInterceptors(PdfUploadInterceptor)
  @ApiOperation({
    summary: 'Upload a vendor bill as PDF (owner or accountant)',
    description:
      'Reads the PDF text and extracts the bill number, vendor, GSTIN, date, taxable value, GST and total. ' +
      'The bill is stored as `needs_review` with the extraction result (`missing` fields and `warnings`); ' +
      'check and correct it, then save it with PUT /api/bills/{id}. Scanned PDFs without text are stored ' +
      'with every field missing.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary', description: `PDF, at most ${MAX_BILL_FILE_BYTES} bytes` },
      },
    },
  })
  @ApiCreatedResponse({ description: 'The new bill with `extraction`' })
  @ApiBadRequestResponse({ description: 'No file, or an empty file' })
  @ApiConflictResponse({ description: 'This PDF was already uploaded (`billId` names the bill)' })
  @ApiPayloadTooLargeResponse({ description: 'Larger than 5 MB' })
  @ApiUnsupportedMediaTypeResponse({ description: 'Not a PDF (the file contents are checked, not only the type)' })
  @ApiUnprocessableEntityResponse({ description: 'Damaged, password-protected or too many pages (`reason`)' })
  @ApiForbiddenResponse({ description: 'Viewers cannot upload bills' })
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedPdf | undefined) {
    return this.bills.upload(user, file);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One bill, with what extraction found at upload' })
  @ApiNotFoundResponse({ description: 'No such bill in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bills.get(user.businessId, id);
  }

  @Get(':id/document')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'The uploaded PDF' })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The PDF file' })
  @ApiNotFoundResponse({ description: 'No such bill in this business' })
  async document(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<StreamableFile> {
    const { fileName, content } = await this.bills.document(user.businessId, id);
    // A fixed type with nosniff: the browser only ever treats the bytes as a PDF.
    return new StreamableFile(content, {
      type: 'application/pdf',
      disposition: `inline; filename="${fileName}"`,
      length: content.length,
    });
  }

  @Put(':id')
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Save the checked bill details (owner or accountant); marks the bill `saved`' })
  @ApiBody(openApiBody(saveBillSchema))
  @ApiOkResponse({ description: 'The saved bill' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or GST and total that do not add up' })
  @ApiConflictResponse({ description: 'This vendor’s bill number is already saved' })
  @ApiNotFoundResponse({ description: 'No such bill in this business' })
  save(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(saveBillSchema)) body: SaveBillInput,
  ) {
    return this.bills.save(user.businessId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Delete a bill and its PDF (owner or accountant)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such bill in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.bills.delete(user.businessId, id);
  }
}
