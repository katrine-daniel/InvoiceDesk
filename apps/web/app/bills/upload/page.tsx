import { BillUploadForm } from '../../../components/BillUploadForm';
import { AppHeader, NeedsApi } from '../../../components/ui';
import { apiUrl } from '../../../lib/server';

export const dynamic = 'force-dynamic';

export default function UploadBillPage() {
  if (!apiUrl()) return <NeedsApi title="Upload a bill" active="bills" />;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <AppHeader title="Upload a bill" active="bills" demo={false} />
      <BillUploadForm />
    </main>
  );
}
