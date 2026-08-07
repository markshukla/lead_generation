import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';

export type BulkWhatsAppPayload = {
    candidate_ids: number[];
    templateName: string;
    languageCode: string;
    components?: any[];
};

export const CandidateWhatsAppService = {
    bulk_send: async (payload: BulkWhatsAppPayload | FormData): Promise<{ status: string; message: string }> => {
        try {
            const isFormData = payload instanceof FormData;
            const headers = isFormData ? { 'Content-Type': 'multipart/form-data' } : { 'Content-Type': 'application/json' };
            
            const response = await apiClient.post(
                API_ROUTES.whatsapp.contactBulkSend,
                payload,
                { headers }
            );
            return response.data;
        } catch (error: any) {
            throw new Error(error.response?.data?.error || error.message || 'Failed to send bulk WhatsApp messages');
        }
    }
};
