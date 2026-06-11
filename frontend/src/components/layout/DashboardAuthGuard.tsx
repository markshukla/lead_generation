'use client';

import { useEffect, useState } from 'react';
import { UploadLimitsPreloader } from '@/components/providers/UploadLimitsPreloader';

/**
 * Redirects to login when there is no JWT. Prevents dashboard pages from hanging
 * on API calls with a stale token after a DB restore or session expiry.
 */
export function DashboardAuthGuard({ children }: { children: React.ReactNode }) {
    const [allowed, setAllowed] = useState(false);

    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token) {
            window.location.replace('/login');
            return;
        }
        setAllowed(true);
    }, []);

    if (!allowed) {
        return (
            <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
                Checking session…
            </div>
        );
    }

    return (
        <>
            <UploadLimitsPreloader />
            {children}
        </>
    );
}
