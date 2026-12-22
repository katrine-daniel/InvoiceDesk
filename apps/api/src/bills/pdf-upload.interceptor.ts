import { MAX_BILL_FILE_BYTES } from '@invoicedesk/shared';
import {
  Injectable,
  PayloadTooLargeException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { fileTooLarge } from './bills.service';

/**
 * Reads one file from the multipart field `file` into memory (nothing is written to disk) and stops reading
 * as soon as it passes the size limit, so a huge upload is cut off early. Answers 413 with a readable message.
 */
const MulterPdf = FileInterceptor('file', {
  limits: { fileSize: MAX_BILL_FILE_BYTES, files: 1, fields: 2, parts: 3, headerPairs: 50 },
});

@Injectable()
export class PdfUploadInterceptor implements NestInterceptor {
  private readonly multer = new MulterPdf();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.multer.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) throw fileTooLarge();
      throw error;
    }
  }
}
