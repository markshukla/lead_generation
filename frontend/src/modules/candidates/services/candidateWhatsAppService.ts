import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { getErrorMessage, type WhatsAppTemplateComponent } from '@/modules/whatsapp/types';

export type BulkWhatsAppPayload = {
    candidate_ids: number[];
    templateName: string;
    languageCode: string;
    components?: WhatsAppTemplateComponent[];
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
        } catch (error: unknown) {
            const responseError =
                typeof error === 'object' &&
                error !== null &&
                'response' in error &&
                typeof (error as { response?: { data?: { error?: string } } }).response?.data?.error === 'string'
                    ? (error as { response: { data: { error: string } } }).response.data.error
                    : null;
            throw new Error(responseError || getErrorMessage(error) || 'Failed to send bulk WhatsApp messages');
        }
    }
};
