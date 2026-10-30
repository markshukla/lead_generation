import { useQuery, useMutation } from '@tanstack/react-query';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';

export interface WhatsAppTemplateButton {
    type: string;
    text: string;
    phoneNumber?: string;
    urlType?: string;
    urlValue?: string;
    offerCode?: string;
}

export interface WhatsAppTemplate {
    id: number;
    meta_template_id: string | null;
    name: string;
    category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
    language: string;
    language_name: string;
    header_type: 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION';
    header_content: string;
    body: string;
    footer: string;
    buttons: WhatsAppTemplateButton[];
    status: 'Draft' | 'Pending Approval' | 'Approved' | 'Rejected';
    is_deleted: boolean;
    created_at: string;
    updated_at: string;
}

interface FetchTemplatesParams {
    search?: string;
    category?: string;
    status?: string;
    language?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    limit?: number;
}

const fetchTemplates = async (params: FetchTemplatesParams) => {
    const response = await apiClient.get(API_ROUTES.whatsapp.templates, { params });
    const data = response.data;
    const results = Array.isArray(data) ? data : data.results || [];
    let filtered = results;
    if (params.search) {
        filtered = filtered.filter((t: WhatsAppTemplate) =>
            t.name.toLowerCase().includes(params.search!.toLowerCase()),
        );
    }
    if (params.category && params.category !== 'all') {
        filtered = filtered.filter((t: WhatsAppTemplate) => t.category === params.category);
    }
    if (params.status && params.status !== 'all') {
        filtered = filtered.filter((t: WhatsAppTemplate) => t.status === params.status);
    }
    if (params.language && params.language !== 'all') {
        filtered = filtered.filter((t: WhatsAppTemplate) => t.language === params.language);
    }

    const limit = params.limit || 10;
    const page = params.page || 1;
    const paginated = filtered.slice((page - 1) * limit, page * limit);
    const totalPages = Math.ceil(filtered.length / limit);

    return {
        templates: paginated,
        total: filtered.length,
        totalPages,
        page,
    };
};

export const useWhatsAppTemplatesQuery = (params: FetchTemplatesParams) => {
    return useQuery({
        queryKey: ['whatsapp_templates', params],
        queryFn: () => fetchTemplates(params),
    });
};

export const useCreateWhatsAppTemplateMutation = () => {
    return useMutation({
        mutationFn: async (payload: FormData | Record<string, unknown>) => {
            const response = await apiClient.post(API_ROUTES.whatsapp.templates, payload);
            return response.data;
        },
    });
};

export const useUpdateWhatsAppTemplateMutation = () => {
    return useMutation({
        mutationFn: async ({ id, payload }: { id: number; payload: FormData | Record<string, unknown> }) => {
            const response = await apiClient.put(API_ROUTES.whatsapp.templateDetail(id), payload);
            return response.data;
        },
    });
};

export const useDeleteWhatsAppTemplateMutation = () => {
    return useMutation({
        mutationFn: async (id: number) => {
            const response = await apiClient.delete(API_ROUTES.whatsapp.templateDetail(id));
            return response.data;
        },
    });
};

export const useSyncWhatsAppTemplatesMutation = () => {
    return useMutation({
        mutationFn: async () => {
            const response = await apiClient.post(API_ROUTES.whatsapp.templatesSyncMeta);
            return response.data;
        },
    });
};
