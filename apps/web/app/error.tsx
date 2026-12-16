'use client';

import Link from 'next/link';

/** Shown when a page fails unexpectedly; the details stay in the server log. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col justify-center px-4 py-12 text-center">
      <p className="text-sm font-semibold tracking-wide text-indigo-600">INVOICEDESK</p>
      <h1 className="mt-2 text-2xl font-bold">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate-600">The page could not be loaded. Try again in a moment.</p>
      <div className="mt-6 flex justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Try again
        </button>
        <Link href="/" className="rounded-md px-4 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-200">
          All invoices
        </Link>
      </div>
    </main>
  );
}
