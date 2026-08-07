import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';

export function useWhatsAppUnreadCount() {
    const { data: enabled } = useWhatsAppEnabled();

    const { data, error, isLoading, refetch } = useQuery({
        queryKey: ['whatsapp-unread-count'],
        queryFn: () =>
            apiClient
                .get(API_ROUTES.whatsapp.contactUnreadCount)
                .then((res) => res.data),
        refetchInterval: enabled ? 15000 : false,
        enabled: Boolean(enabled),
    });

    return {
        unreadCount: data?.unread_count || 0,
        isLoading,
        isError: !!error,
        mutate: refetch,
    };
}
