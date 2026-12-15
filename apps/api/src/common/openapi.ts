import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { z, type ZodType } from 'zod';

/** The OpenAPI schema for a request body, generated from the same zod schema that validates it. */
export function openApiBody(schema: ZodType): { schema: SchemaObject } {
  return { schema: z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }) as SchemaObject };
}
