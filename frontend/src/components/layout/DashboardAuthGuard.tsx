'use client';

import { useSyncExternalStore } from 'react';
import { UploadLimitsPreloader } from '@/components/providers/UploadLimitsPreloader';

function subscribeToAuthStorage(onStoreChange: () => void) {
    window.addEventListener('storage', onStoreChange);
    return () => window.removeEventListener('storage', onStoreChange);
}

function getAuthTokenSnapshot() {
    return localStorage.getItem('token');
}

function getServerAuthTokenSnapshot() {
    return null;
}

/**
 * Redirects to login when there is no JWT. Prevents dashboard pages from hanging
 * on API calls with a stale token after a DB restore or session expiry.
 */
export function DashboardAuthGuard({ children }: { children: React.ReactNode }) {
    const token = useSyncExternalStore(
        subscribeToAuthStorage,
        getAuthTokenSnapshot,
        getServerAuthTokenSnapshot,
    );

    if (typeof window !== 'undefined' && !token) {
        window.location.replace('/login');
        return (
            <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
                Checking session…
            </div>
        );
    }

    if (!token) {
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
