import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export const EMAIL_DIRECTION = {
    INBOUND: 'inbound',
    OUTBOUND: 'outbound',
} as const;

export type EmailDirection = (typeof EMAIL_DIRECTION)[keyof typeof EMAIL_DIRECTION];

export type CandidateEmailDirectionFilter = EmailDirection | 'all';

export type ConversationThreadSummary = {
    id: number;
    thread_key: string;
    subject: string;
    subject_normalized: string;
    last_message_at: string;
    preview: string;
    unread_count: number;
    message_count: number;
    last_direction: EmailDirection | '';
    mailbox: string;
    provider: string;
    is_closed: boolean;
    participants_display: string[];
};

export type CandidateEmailLog = {
    id: number;
    message_id: string;
    subject: string;
    sender: string;
    recipient: string;
    recipients_list: string[];
    cc: string | null;
    bcc: string | null;
    direction: EmailDirection;
    sent_at: string;
    body_text: string | null;
    body_paragraphs: string[];
    mailbox: string;
    has_attachments_flag: boolean;
    company_mailbox: string;
    company_sender_display: string;
    counterparty_display: string;
    is_read?: boolean;
};

type PaginatedEnvelope<T> = {
    success: boolean;
    data: T;
    next_cursor?: string | null;
    count?: number;
};

export type PaginatedResult<T> = {
    items: T;
    nextCursor: string | null;
};

function unwrapPaginated<T>(responseData: unknown): PaginatedResult<T> {
    const envelope = responseData as PaginatedEnvelope<T>;
    const data = unwrapApiResponse<T>(envelope);
    return {
        items: data,
        nextCursor: envelope.next_cursor ?? null,
    };
}

export async function listCandidateEmailThreads(
    candidateId: number | string,
    config?: { signal?: AbortSignal; cursor?: string; limit?: number; unreadOnly?: boolean },
): Promise<PaginatedResult<ConversationThreadSummary[]>> {
    const response = await apiClient.get<PaginatedEnvelope<ConversationThreadSummary[]>>(
        API_ROUTES.candidates.emailThreads(candidateId),
        {
            signal: config?.signal,
            params: {
                cursor: config?.cursor,
                limit: config?.limit,
                unread_only: config?.unreadOnly ? 'true' : undefined,
            },
        },
    );
    return unwrapPaginated(response.data);
}

export async function listThreadMessages(
    threadId: number | string,
    config?: { signal?: AbortSignal; cursor?: string; limit?: number },
): Promise<PaginatedResult<CandidateEmailLog[]>> {
    const response = await apiClient.get<PaginatedEnvelope<CandidateEmailLog[]>>(
        API_ROUTES.emails.threadMessages(threadId),
        {
            signal: config?.signal,
            params: { cursor: config?.cursor, limit: config?.limit },
        },
    );
    return unwrapPaginated(response.data);
}

export async function sendCandidateEmail(
    candidateId: number | string,
    body: {
        subject: string;
        body_html?: string;
        body_text?: string;
        to?: string[];
        cc?: string[];
        bcc?: string[];
    },
): Promise<CandidateEmailLog> {
    const response = await apiClient.post<{ success: boolean; data: CandidateEmailLog }>(
        API_ROUTES.candidates.sendEmail(candidateId),
        body,
    );
    return unwrapApiResponse<CandidateEmailLog>(response.data);
}

export async function replyToThread(
    threadId: number | string,
    body: {
        body_html?: string;
        body_text?: string;
        reply_all?: boolean;
        cc?: string[];
    },
): Promise<CandidateEmailLog> {
    const response = await apiClient.post<{ success: boolean; data: CandidateEmailLog }>(
        API_ROUTES.emails.threadReply(threadId),
        body,
    );
    return unwrapApiResponse<CandidateEmailLog>(response.data);
}

/** @deprecated Use listCandidateEmailThreads — kept for backward compatibility */
export async function listCandidateEmails(
    candidateId: number | string,
    config?: { signal?: AbortSignal; direction?: CandidateEmailDirectionFilter },
): Promise<CandidateEmailLog[]> {
    const direction = config?.direction ?? EMAIL_DIRECTION.INBOUND;
    const params = direction === 'all' ? { direction: 'all' } : { direction };
    const response = await apiClient.get<{ success: boolean; data: CandidateEmailLog[] }>(
        API_ROUTES.candidates.emails(candidateId),
        { signal: config?.signal, params },
    );
    return unwrapApiResponse<CandidateEmailLog[]>(response.data);
}
