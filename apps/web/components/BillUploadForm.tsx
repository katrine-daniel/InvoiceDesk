'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { uploadBillAction, type UploadBillState } from '../app/bills/actions';
import { MAX_BILL_FILE_MB, pdfFileProblem } from '../lib/bills';
import { inputClass, primaryButton } from './styles';

/** Choose a PDF and upload it. The file is checked here first (type, size) and again by the API. */
export function BillUploadForm() {
  const [state, action, pending] = useActionState<UploadBillState, FormData>(uploadBillAction, {});
  const [problem, setProblem] = useState<string | null>(null);
  const message = problem ?? state.message;
  return (
    <form
      action={action}
      onSubmit={(event) => {
        const input = event.currentTarget.elements.namedItem('file') as HTMLInputElement | null;
        const found = pdfFileProblem(input?.files?.[0]);
        setProblem(found);
        if (found) event.preventDefault();
      }}
      className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
    >
      {message && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {message}{' '}
          {!problem && state.existingBillId && (
            <Link href={`/bills/${state.existingBillId}`} className="font-medium underline">
              Open that bill
            </Link>
          )}
        </p>
      )}
      <div>
        <label htmlFor="file" className="block text-sm font-medium text-slate-700">
          Bill (PDF)
        </label>
        <input
          id="file"
          name="file"
          type="file"
          accept="application/pdf,.pdf"
          required
          aria-describedby="file-hint"
          aria-invalid={message ? true : undefined}
          onChange={(event) => setProblem(pdfFileProblem(event.currentTarget.files?.[0]))}
          className={`${inputClass} file:mr-3 file:rounded file:border-0 file:bg-indigo-50 file:px-3 file:py-1 file:text-indigo-700`}
        />
        <p id="file-hint" className="mt-1 text-xs text-slate-500">
          A PDF of up to {MAX_BILL_FILE_MB} MB with selectable text. The bill number, vendor, date, GST and total are
          read from it; you check them before saving. Scanned images cannot be read yet: you can still upload them and
          type the details.
        </p>
      </div>
      <button type="submit" className={primaryButton} disabled={pending}>
        {pending ? 'Uploading and reading…' : 'Upload and read'}
      </button>
    </form>
  );
}
