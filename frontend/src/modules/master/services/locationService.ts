import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export type LocationSuggestion = {
    id: number;
    label: string;
    city: string;
    state: string;
};

export const locationService = {
    async searchLocations(
        q: string,
        config?: { signal?: AbortSignal; limit?: number },
    ): Promise<LocationSuggestion[]> {
        const trimmed = q.trim();
        if (trimmed.length < 2) return [];
        const response = await apiClient.get(API_ROUTES.master.locationSearch, {
            params: { q: trimmed, limit: config?.limit ?? 10 },
            signal: config?.signal,
        });
        const data = unwrapApiResponse<LocationSuggestion[]>(response.data);
        return Array.isArray(data) ? data : [];
    },
};
