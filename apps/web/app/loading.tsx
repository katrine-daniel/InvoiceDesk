export default function Loading() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6" aria-busy="true">
      <p className="text-sm font-semibold tracking-wide text-indigo-600">INVOICEDESK</p>
      <div className="mt-6 animate-pulse space-y-4">
        <div className="h-8 w-48 rounded bg-slate-200" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-lg bg-slate-200" />
          ))}
        </div>
        <div className="h-64 rounded-lg bg-slate-200" />
      </div>
      <p className="sr-only">Loading…</p>
    </main>
  );
}
