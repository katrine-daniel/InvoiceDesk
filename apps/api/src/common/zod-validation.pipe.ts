import { fieldErrors } from '@invoicedesk/shared';
import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Validates a request body against a shared zod schema and returns the parsed (normalised) value.
 * Errors come back as 400 `{ message, errors: { field: message } }`.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Some fields are not valid',
        errors: fieldErrors(result.error),
      });
    }
    return result.data;
  }
}
