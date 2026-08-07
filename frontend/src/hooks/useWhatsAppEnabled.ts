'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export const whatsAppEnabledQueryKey = ['public-config', 'enable-whatsapp'] as const;

type PublicFeatureConfig = {
    enable_whatsapp?: boolean;
};

export function useWhatsAppEnabled() {
    return useQuery({
        queryKey: whatsAppEnabledQueryKey,
        queryFn: async () => {
            const response = await apiClient.get(API_ROUTES.config.public, { timeout: 15_000 });
            const data = unwrapApiResponse<PublicFeatureConfig>(response.data);
            return Boolean(data.enable_whatsapp);
        },
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        retry: 2,
    });
}
