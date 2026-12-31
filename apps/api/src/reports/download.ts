import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';

/** Sends a generated file as a private, uncached attachment. */
export function download(res: Response, body: Buffer, type: string, fileName: string): StreamableFile {
  res.setHeader('Cache-Control', 'private, no-store');
  return new StreamableFile(body, { type, disposition: `attachment; filename="${fileName}"`, length: body.length });
}
