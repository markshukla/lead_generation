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

export interface LeadWritePayload {
    first_name?: string;
    last_name?: string;
    role?: string;
    email?: string;
    phone?: string;
    company_name?: string;
    industry?: string;
    address?: string;
    city?: string;
    country?: string;
    timezone?: string;
    lead_source?: string;
    status?: string;
    referred_through?: string;
    notes?: string;
    report_to?: number | null;
}

/** Leads list API payload (paginated or list) */
export type LeadsListPayload =
    | LeadListItem[]
    | { count?: number; results?: LeadListItem[]; next?: string | null; previous?: string | null };

const LEADS_MAX_PAGES = 20;
const LEADS_PAGE_SIZE = 100;

function isPaginatedLeadsPayload(
    payload: LeadsListPayload,
): payload is { count?: number; results?: LeadListItem[]; next?: string | null; previous?: string | null } {
    return !Array.isArray(payload) && typeof payload === 'object' && payload !== null && 'results' in payload;
}

export const leadsService = {
    /** Fetch all lead pages so older clients (e.g. KPRO) are not hidden behind default page size. */
    getLeads: async (): Promise<LeadListItem[]> => {
        const aggregated: LeadListItem[] = [];
        for (let page = 1; page <= LEADS_MAX_PAGES; page += 1) {
            const response = await apiClient.get(API_ROUTES.leads.list, {
                params: { page, size: LEADS_PAGE_SIZE },
            });
            const payload = unwrapApiResponse<LeadsListPayload>(response.data);
            if (Array.isArray(payload)) {
                return payload;
            }
            if (!isPaginatedLeadsPayload(payload)) {
                return aggregated;
            }
            const batch = payload.results ?? [];
            aggregated.push(...batch);
            if (!payload.next || batch.length === 0) {
                break;
            }
        }
        return aggregated;
    },

    getLead: async (id: number | string) => {
        const response = await apiClient.get(API_ROUTES.leads.detail(id));
        return unwrapApiResponse<LeadListItem>(response.data);
    },

    createLead: async (data: LeadWritePayload) => {
        const response = await apiClient.post(API_ROUTES.leads.list, data);
        const created = unwrapApiResponse<LeadListItem>(response.data);
        return created.id ? leadsService.getLead(created.id) : created;
    },

    updateLead: async (id: number | string, data: LeadWritePayload) => {
        await apiClient.patch(API_ROUTES.leads.detail(id), data);
        return leadsService.getLead(id);
    },

    updateLeadWithMeta: async (id: number | string, data: LeadWritePayload) => {
        const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const response = await apiClient.patch(API_ROUTES.leads.detail(id), data);
        const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const patched = unwrapApiResponse<LeadListItem>(response.data);
        const lead = patched.id ? await leadsService.getLead(patched.id) : await leadsService.getLead(id);
        return {
            lead,
            status: response.status,
            durationMs: Math.round(finishedAt - startedAt),
        };
    },

    deleteLead: async (id: number | string) => {
        await apiClient.delete(API_ROUTES.leads.detail(id));
    },

    exportLeadsCsvBlob: async (params?: { search?: string; status?: string }) => {
        const response = await apiClient.get(API_ROUTES.leads.export, {
            params,
            responseType: 'blob',
        });
        return response.data as Blob;
    },
};
