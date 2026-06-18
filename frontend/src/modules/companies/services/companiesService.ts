import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';
import type { JobOwner } from '@/modules/jobs/services/jobsService';

export interface CompanyMemberOption {
    id: number | null;
    user: JobOwner;
    role_name?: string | null;
}

export const companiesService = {
    async getMembers(config?: { signal?: AbortSignal }) {
        const response = await apiClient.get(API_ROUTES.companies.members, {
            signal: config?.signal,
        });
        return unwrapApiResponse<CompanyMemberOption[]>(response.data);
    },
};
