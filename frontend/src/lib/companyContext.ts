import { apiClient } from '@/services/apiClient';

type CompanyRef = { id: string | number };

/**
 * Keep localStorage `company_id` and the axios `X-Company-Id` header aligned with
 * the user's active companies. Stale IDs (e.g. from an old session) are replaced
 * or cleared so tenant-scoped APIs do not 403 and fall back to degraded UI.
 */
export function syncActiveCompanyId(companies?: CompanyRef[] | null): string | null {
    if (typeof window === 'undefined') return null;

    const validIds = (companies ?? []).map((company) => String(company.id));
    const stored = localStorage.getItem('company_id');

    if (stored && validIds.includes(stored)) {
        apiClient.defaults.headers.common['X-Company-Id'] = stored;
        return stored;
    }

    if (validIds.length > 0) {
        const id = validIds[0];
        localStorage.setItem('company_id', id);
        apiClient.defaults.headers.common['X-Company-Id'] = id;
        return id;
    }

    if (stored) {
        localStorage.removeItem('company_id');
        delete apiClient.defaults.headers.common['X-Company-Id'];
    }

    return null;
}
