import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

/** Lead row from list / detail APIs */
export interface LeadListItem {
    id: number;
    first_name?: string | null;
    last_name?: string | null;
    role?: string | null;
    email?: string | null;
    phone?: string | null;
    company_name?: string | null;
    status?: string | null;
    lead_source?: string | null;
    created_at?: string | null;
}

/** Leads list API payload (paginated or list) */
export type LeadsListPayload =
    | LeadListItem[]
    | { count?: number; results?: LeadListItem[]; next?: string | null; previous?: string | null };

export const leadsService = {
    getLeads: async () => {
        const response = await apiClient.get(API_ROUTES.leads.list);
        return unwrapApiResponse<LeadsListPayload>(response.data);
    },
};
