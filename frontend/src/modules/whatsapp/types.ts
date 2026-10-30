/** Shared WhatsApp UI / API shapes for chat, templates, and bulk send. */

export type WhatsAppContact = {
    id: number | string;
    name?: string;
    phone_number?: string;
    unread_count?: number;
    unread?: number;
    full_name?: string;
    email?: string;
    company?: { name?: string };
    last_message?: string | WhatsAppMessage | null;
    last_message_time?: string;
    last_message_direction?: 'inbound' | 'outbound' | string;
    last_message_status?: string;
    last_message_type?: string;
    last_interaction_at?: string;
};

export type WhatsAppQuotedMessage = {
    sender_name?: string;
    content?: string;
};

export type WhatsAppMessage = {
    id: number | string;
    status?: string;
    error_reason?: string | null;
    message_id?: string | null;
    body?: string;
    message?: string;
    content?: string;
    direction?: string;
    created_at?: string;
    contact?: number | string | { id?: number | string };
    type?: string;
    message_type?: string;
    attachment_url?: string;
    attachment_name?: string;
    quoted_message?: WhatsAppQuotedMessage | null;
};

export type WhatsAppTemplateButton = {
    type: string;
    text: string;
    urlValue?: string;
    urlType?: string;
    countryCode?: string;
    phoneNumber?: string;
    offerCode?: string;
};

export type WhatsAppHeaderType = 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION';

export type WhatsAppTemplateRecord = {
    id?: number | string;
    name: string;
    category?: string;
    language?: string;
    header_type?: WhatsAppHeaderType | string;
    header_content?: string;
    body?: string;
    footer?: string;
    buttons?: WhatsAppTemplateButton[];
    status?: string;
    [key: string]: unknown;
};

export type WhatsAppTemplateComponent = Record<string, unknown>;

export function getErrorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'object' && error !== null && 'message' in error) {
        const message = (error as { message: unknown }).message;
        if (typeof message === 'string') return message;
    }
    return 'Something went wrong';
}

export function captureTemplateVariableNames(text: string): string[] {
    return Array.from(text.matchAll(/\{\{([^}]+)\}\}/g))
        .map((match) => match[1]?.trim() ?? '')
        .filter(Boolean);
}
