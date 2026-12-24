import { MAX_BANK_CSV_BYTES } from '@invoicedesk/shared';
import {
  Injectable,
  PayloadTooLargeException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Observable } from 'rxjs';
import { csvTooLarge } from './bank.service';

/** Reads one file from the multipart field `file` into memory and stops at the size limit (413). */
const MulterCsv = FileInterceptor('file', {
  limits: { fileSize: MAX_BANK_CSV_BYTES, files: 1, fields: 2, parts: 3, headerPairs: 50 },
});

@Injectable()
export class CsvUploadInterceptor implements NestInterceptor {
  private readonly multer = new MulterCsv();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.multer.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) throw csvTooLarge();
      throw error;
    }
  }
}
