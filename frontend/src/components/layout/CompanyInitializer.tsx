'use client';

import { useEffect } from 'react';
import { authService } from '@/modules/auth/services/authService';
import { syncActiveCompanyId } from '@/lib/companyContext';

/**
 * Invisible component that keeps `company_id` aligned with the user's active companies.
 * On mount, fetches profile and repairs stale or invalid localStorage values.
 */
export function CompanyInitializer() {
    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token) return;

        authService
            .getProfile()
            .then((profile) => {
                syncActiveCompanyId(profile.companies);
            })
            .catch(() => {
                // Silently ignore — the individual pages handle their own errors
            });
    }, []);

    return null;
}
