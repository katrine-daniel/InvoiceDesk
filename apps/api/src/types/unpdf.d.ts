// unpdf ships its types through package.json "exports", which this CommonJS project's module resolution
// does not read. These are the parts the API uses.
declare module 'unpdf' {
  export interface PDFDocumentProxy {
    numPages: number;
    /** Not present on every build of pdf.js that unpdf ships. */
    destroy?: () => Promise<void>;
  }
  export function getDocumentProxy(data: Uint8Array, options?: Record<string, unknown>): Promise<PDFDocumentProxy>;
  export function extractText(
    pdf: PDFDocumentProxy,
    options: { mergePages: false },
  ): Promise<{ totalPages: number; text: string[] }>;
}
