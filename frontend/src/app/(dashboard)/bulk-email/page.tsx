import { Suspense } from 'react';
import { BulkEmailPage } from '@/modules/bulk-email/pages/BulkEmailPage';

export default function Page() {
    return (
        <Suspense
            fallback={
                <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
                    Loading…
                </div>
            }
        >
            <BulkEmailPage />
        </Suspense>
    );
}
