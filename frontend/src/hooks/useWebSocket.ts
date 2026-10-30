import { useEffect, useRef, useState } from 'react';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { resolveWebSocketBaseUrl } from '@/services/apiBaseUrl';
import type { WhatsAppMessage } from '@/modules/whatsapp/types';

export function useWebSocket(
    contactId: string | null,
    onMessageUpdate?: (data: WhatsAppMessage) => void,
) {
    const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
    const [nextPageUrl, setNextPageUrl] = useState<string | null>(null);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const ws = useRef<WebSocket | null>(null);

    useEffect(() => {
        setMessages([]);
        setNextPageUrl(null);
        if (!contactId) return;

        let reconnectTimer: ReturnType<typeof setTimeout>;

        const connect = () => {
            const wsUrl = `${resolveWebSocketBaseUrl()}/ws/whatsapp/${contactId}/`;
            ws.current = new WebSocket(wsUrl);

            ws.current.onopen = () => {
                apiClient
                    .get(API_ROUTES.whatsapp.messages, { params: { contact: contactId } })
                    .then((res) => {
                        const data = res.data;
                        const history = data.results !== undefined ? data.results : data;
                        setMessages([...history].reverse());
                        setNextPageUrl(data.next || null);
                    })
                    .catch(() => {
                        // WebSocket chat degrades gracefully when history fetch fails.
                    });
            };

            ws.current.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === 'new_message') {
                        setMessages((prev) => {
                            const existingIndex = prev.findIndex((m) => m.id === data.message.id);
                            if (existingIndex >= 0) {
                                const newPrev = [...prev];
                                newPrev[existingIndex] = { ...newPrev[existingIndex], ...data.message };
                                return newPrev;
                            }
                            return [...prev, data.message];
                        });
                        onMessageUpdate?.(data.message);
                    } else if (data.type === 'status_update') {
                        setMessages((prev) =>
                            prev.map((msg) =>
                                msg.id === data.message.id
                                    ? {
                                          ...msg,
                                          status: data.message.status,
                                          error_reason: data.message.error_reason,
                                          message_id: data.message.message_id,
                                      }
                                    : msg,
                            ),
                        );
                        onMessageUpdate?.(data.message);
                    }
                } catch {
                    // Ignore malformed websocket payloads.
                }
            };

            ws.current.onclose = () => {
                reconnectTimer = setTimeout(connect, 3000);
            };
        };

        connect();

        return () => {
            clearTimeout(reconnectTimer);
            if (ws.current) {
                ws.current.onclose = null;
                ws.current.close();
            }
        };
    }, [contactId]);

    const loadMoreMessages = async () => {
        if (!nextPageUrl || isLoadingMore) return;
        setIsLoadingMore(true);
        try {
            const res = await apiClient.get(nextPageUrl);
            const data = res.data;
            const olderHistory = data.results !== undefined ? data.results : data;
            
            setMessages((prev) => {
                // Reverse the older messages so they are chronological, then prepend them
                return [...[...olderHistory].reverse(), ...prev];
            });
            setNextPageUrl(data.next || null);
        } catch (error) {
            console.error("Failed to load more messages", error);
        } finally {
            setIsLoadingMore(false);
        }
    };

    const sendMessage = (message: unknown) => {
        if (ws.current && ws.current.readyState === WebSocket.OPEN) {
            ws.current.send(JSON.stringify(message));
        }
    };

    return { 
        messages, 
        setMessages, 
        sendMessage, 
        loadMoreMessages, 
        hasMore: !!nextPageUrl, 
        isLoadingMore 
    };
}
