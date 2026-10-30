'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function LeadsToClientsRedirect() {
    const router = useRouter();
    const searchParams = useSearchParams();

    useEffect(() => {
        const query = searchParams.toString();
        router.replace(query ? `/clients?${query}` : '/clients');
    }, [router, searchParams]);

    return (
        <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
            Redirecting to clients…
        </div>
    );
}

/** Kept so /leads bookmarks and nginx split routing still resolve, then hop to /clients. */
export default function LeadsRedirectPage() {
    return (
        <Suspense
            fallback={
                <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
                    Redirecting to clients…
                </div>
            }
        >
            <LeadsToClientsRedirect />
        </Suspense>
    );
}
