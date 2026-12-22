import { createHash } from 'node:crypto';
import {
  extractBillFields,
  looksLikePdf,
  MAX_BILL_FILE_BYTES,
  PDF_MEDIA_TYPES,
  safePdfFileName,
  type AuthUser,
  type BillDetail,
  type BillRecord,
  type ListBillsQuery,
  type Page,
  type SaveBillInput,
} from '@invoicedesk/shared';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { BILL_STORE, DuplicateBillFileError, type BillStore } from './bill-store';
import { PDF_TEXT_READER, PdfReadError, type PdfTextReader } from './pdf-text';

const NOT_FOUND = 'Bill not found';
const MAX_MB = MAX_BILL_FILE_BYTES / (1024 * 1024);

/** The parts of an uploaded file the service uses (multer gives more). */
export interface UploadedFile {
  originalname?: string;
  mimetype?: string;
  size: number;
  buffer: Buffer;
}

export const fileTooLarge = () =>
  new PayloadTooLargeException(`The file is larger than ${MAX_MB} MB. Upload a smaller PDF.`);

/**
 * Purchase bills: check and read an uploaded PDF, store it with what extraction found, and save the details
 * once the user has corrected them.
 */
@Injectable()
export class BillsService {
  constructor(
    @Inject(BILL_STORE) private readonly store: BillStore,
    @Inject(PDF_TEXT_READER) private readonly reader: PdfTextReader,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
  ) {}

  list(businessId: string, query: ListBillsQuery): Promise<Page<BillRecord>> {
    return this.store.list(businessId, query);
  }

  async get(businessId: string, id: string): Promise<BillDetail> {
    const bill = await this.store.get(businessId, id);
    if (!bill) throw new NotFoundException(NOT_FOUND);
    return bill;
  }

  /**
   * Checks the file (present, not empty, within the size limit, really a PDF), refuses a PDF the business has
   * already uploaded, reads its text and stores the bill as `needs_review`. A PDF without text (a scan) is
   * still stored: the user enters the details by hand.
   */
  async upload(user: AuthUser, file: UploadedFile | undefined): Promise<BillDetail> {
    if (!file) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Choose a PDF file to upload',
        errors: { file: 'Choose a PDF file to upload' },
      });
    }
    if (file.size === 0 || file.buffer.length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'The file is empty',
        errors: { file: 'The file is empty' },
      });
    }
    if (file.size > MAX_BILL_FILE_BYTES || file.buffer.length > MAX_BILL_FILE_BYTES) throw fileTooLarge();
    const claimsPdf = PDF_MEDIA_TYPES.includes((file.mimetype ?? '').toLowerCase() as (typeof PDF_MEDIA_TYPES)[number]);
    if (!claimsPdf || !looksLikePdf(file.buffer)) {
      throw new UnsupportedMediaTypeException('Only PDF files can be uploaded');
    }

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await this.store.findByFileHash(user.businessId, sha256);
    if (existing) throw this.duplicateFile(existing);

    let pdf;
    try {
      pdf = await this.reader.read(file.buffer);
    } catch (error) {
      if (error instanceof PdfReadError) {
        throw new HttpException(
          { statusCode: 422, message: error.message, reason: error.reason },
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      throw error;
    }

    const business = await this.accounts.getBusiness(user.businessId);
    const extraction = extractBillFields(pdf.text, { ownGstin: business?.gstin });
    try {
      return await this.store.create(user.businessId, {
        fileName: safePdfFileName(file.originalname),
        fileSize: file.buffer.length,
        pageCount: pdf.pageCount,
        fileSha256: sha256,
        extraction,
        uploadedById: user.id,
        content: file.buffer,
      });
    } catch (error) {
      // The same file uploaded twice at the same moment: the unique index lets only one through.
      if (error instanceof DuplicateBillFileError) throw this.duplicateFile(error.billId);
      throw error;
    }
  }

  /** Saves the corrected details. The same vendor's bill number can only be saved once. */
  async save(businessId: string, id: string, input: SaveBillInput): Promise<BillDetail> {
    await this.get(businessId, id);
    const duplicate = await this.store.findSavedDuplicate(businessId, input, id);
    if (duplicate) {
      throw new ConflictException({
        statusCode: 409,
        message: `Bill ${input.billNumber} from this vendor is already saved`,
        errors: { billNumber: 'This vendor’s bill number is already saved' },
        billId: duplicate,
      });
    }
    const saved = await this.store.save(businessId, id, input);
    if (!saved) throw new NotFoundException(NOT_FOUND);
    return saved;
  }

  async document(businessId: string, id: string): Promise<{ fileName: string; content: Uint8Array }> {
    const doc = await this.store.document(businessId, id);
    if (!doc) throw new NotFoundException(NOT_FOUND);
    return doc;
  }

  async delete(businessId: string, id: string): Promise<void> {
    if (!(await this.store.delete(businessId, id))) throw new NotFoundException(NOT_FOUND);
  }

  private duplicateFile(billId: string | null): ConflictException {
    return new ConflictException({ statusCode: 409, message: 'This PDF has already been uploaded', billId });
  }
}
