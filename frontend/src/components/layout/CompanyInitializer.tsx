'use client';

import { useEffect } from 'react';
import { apiClient } from '@/services/apiClient';
import { authService } from '@/modules/auth/services/authService';

/**
 * Invisible component that ensures company_id is stored in localStorage.
 * On mount, if no company_id is present but a token exists, it fetches
 * the user profile to retrieve the first active company and caches it.
 */
export function CompanyInitializer() {
    useEffect(() => {
        const token = localStorage.getItem('token');
        if (!token) return;

        const companyId = localStorage.getItem('company_id');
        if (companyId) return; // Already set, nothing to do

        authService
            .getProfile()
            .then((profile) => {
                const companies = profile.companies;
                if (Array.isArray(companies) && companies.length > 0) {
                    const id = String(companies[0].id);
                    localStorage.setItem('company_id', id);
                    apiClient.defaults.headers.common['X-Company-Id'] = id;
                }
            })
            .catch(() => {
                // Silently ignore — the individual pages handle their own errors
            });
    }, []);

    return null;
}
