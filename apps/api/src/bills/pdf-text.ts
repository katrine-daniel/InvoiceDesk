import { MAX_BILL_PAGES } from '@invoicedesk/shared';

/** The text of a PDF, page by page joined with blank lines. */
export interface PdfText {
  pageCount: number;
  text: string;
}

export type PdfReadFailure = 'unreadable' | 'encrypted' | 'too_many_pages' | 'timeout';

/** A PDF that could not be read. `reason` decides the message the user gets. */
export class PdfReadError extends Error {
  constructor(
    readonly reason: PdfReadFailure,
    message: string,
  ) {
    super(message);
    this.name = 'PdfReadError';
  }
}

/** Reads the text of a PDF. Tests may swap in another implementation. */
export interface PdfTextReader {
  read(bytes: Uint8Array): Promise<PdfText>;
}

export const PDF_TEXT_READER = Symbol('PDF_TEXT_READER');

/** At most this much text is kept: a bill's text is a few kilobytes. */
const MAX_TEXT_LENGTH = 200_000;

/** Turns whatever pdf.js threw into a PdfReadError. */
export function toPdfReadError(error: unknown): PdfReadError {
  if (error instanceof PdfReadError) return error;
  const name = (error as { name?: unknown })?.name;
  if (name === 'PasswordException') {
    return new PdfReadError('encrypted', 'This PDF is password-protected. Remove the password and upload it again.');
  }
  return new PdfReadError('unreadable', 'This file could not be read as a PDF. It may be damaged.');
}

/**
 * pdf.js (through unpdf, no native code) with the options that matter for untrusted files: no `eval` for
 * fonts, no font loading, no system fonts, no logging. Large or slow files are refused.
 */
export class UnpdfTextReader implements PdfTextReader {
  constructor(
    private readonly maxPages = MAX_BILL_PAGES,
    private readonly timeoutMs = 15_000,
  ) {}

  async read(bytes: Uint8Array): Promise<PdfText> {
    const { getDocumentProxy, extractText } = await import('unpdf');
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new PdfReadError('timeout', 'Reading this PDF took too long. Try a smaller file.')),
        this.timeoutMs,
      );
    });
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
    try {
      return await Promise.race([
        (async () => {
          // pdf.js may take over the buffer it is given, so it gets a copy.
          pdf = await getDocumentProxy(new Uint8Array(bytes), {
            isEvalSupported: false,
            disableFontFace: true,
            useSystemFonts: false,
            stopAtErrors: false,
            verbosity: 0,
          });
          if (pdf.numPages > this.maxPages) {
            throw new PdfReadError(
              'too_many_pages',
              `This PDF has ${pdf.numPages} pages; bills can have at most ${this.maxPages}.`,
            );
          }
          const { totalPages, text } = await extractText(pdf, { mergePages: false });
          return { pageCount: totalPages, text: text.join('\n\n').slice(0, MAX_TEXT_LENGTH) };
        })(),
        timeout,
      ]);
    } catch (error) {
      throw toPdfReadError(error);
    } finally {
      clearTimeout(timer);
      // Frees pdf.js's resources where the build supports it; otherwise they go with garbage collection.
      await Promise.resolve(pdf?.destroy?.()).catch(() => undefined);
    }
  }
}
