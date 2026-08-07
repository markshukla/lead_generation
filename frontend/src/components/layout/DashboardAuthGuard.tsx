'use client';

import { useEffect, useSyncExternalStore } from 'react';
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

function subscribeToHydration() {
    return () => undefined;
}

function getHydratedSnapshot() {
    return true;
}

function getServerHydratedSnapshot() {
    return false;
}

/**
 * Redirects to login when there is no JWT. Prevents dashboard pages from hanging
 * on API calls with a stale token after a DB restore or session expiry.
 */
export function DashboardAuthGuard({ children }: { children: React.ReactNode }) {
    const hydrated = useSyncExternalStore(
        subscribeToHydration,
        getHydratedSnapshot,
        getServerHydratedSnapshot,
    );
    const token = useSyncExternalStore(
        subscribeToAuthStorage,
        getAuthTokenSnapshot,
        getServerAuthTokenSnapshot,
    );

    useEffect(() => {
        if (!hydrated || token) return;
        window.location.replace('/login');
    }, [hydrated, token]);

    if (!hydrated || !token) {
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
