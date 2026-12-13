export type PdfTextResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'password_required' | 'password_incorrect' | 'unavailable'; message: string };

export interface PdfTextExtractor {
  extract(bytes: Buffer, password?: string): Promise<PdfTextResult>;
}

type PdfJsModule = {
  getDocument: (src: { data: Uint8Array; password?: string }) => {
    promise: Promise<{
      numPages: number;
      getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string }> }> }>;
    }>;
  };
};

/**
 * PDF.js text extraction. Encrypted files need the password the user stored for that issuer.
 * A failure here does not invent statement fields.
 */
export class PdfJsTextExtractor implements PdfTextExtractor {
  async extract(bytes: Buffer, password?: string): Promise<PdfTextResult> {
    let pdfjs: PdfJsModule;
    try {
      pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as PdfJsModule;
    } catch {
      return {
        ok: false,
        reason: 'unavailable',
        message: 'PDF text extraction is not available in this process.',
      };
    }
    try {
      const loading = pdfjs.getDocument({
        data: new Uint8Array(bytes),
        ...(password ? { password } : {}),
      });
      const doc = await loading.promise;
      const parts: string[] = [];
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
        const page = await doc.getPage(pageNumber);
        const content = await page.getTextContent();
        parts.push(content.items.map((item) => item.str ?? '').join(' '));
      }
      return { ok: true, text: parts.join('\n') };
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      const code = typeof error === 'object' && error && 'code' in error ? Number((error as { code?: number }).code) : 0;
      if (name === 'PasswordException' && code === 2) {
        return { ok: false, reason: 'password_incorrect', message: 'The statement password was rejected.' };
      }
      if (name === 'PasswordException') {
        return {
          ok: false,
          reason: 'password_required',
          message: 'This statement PDF is password protected.',
        };
      }
      return {
        ok: false,
        reason: 'unavailable',
        message: 'The PDF could not be read. No amounts were guessed.',
      };
    }
  }
}
