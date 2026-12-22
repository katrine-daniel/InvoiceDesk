import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col justify-center px-4 py-12 text-center">
      <p className="text-sm font-semibold tracking-wide text-indigo-600">INVOICEDESK</p>
      <h1 className="mt-2 text-2xl font-bold">Not found</h1>
      <p className="mt-2 text-sm text-slate-600">This page does not exist, or it belongs to another business.</p>
      <Link href="/" className="mt-6 text-sm font-medium text-indigo-700 hover:underline">
        Back to invoices
      </Link>
    </main>
  );
}
