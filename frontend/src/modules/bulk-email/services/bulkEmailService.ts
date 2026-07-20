import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import {
    EMAIL_NOT_CONFIGURED_ERROR_CODE,
    EMAIL_NOT_CONFIGURED_USER_MESSAGE,
    getApiError,
    unwrapApiResponse,
} from '@/lib/apiUtils';
import type { BulkEmailCoordinatorOption, BulkEmailUploadConfig } from '@/modules/bulk-email/types';

export type BulkEmailErrorCode =
    | 'INVALID_EMAIL'
    | 'MISSING_EMAIL'
    | 'MISSING_RESUME'
    | 'JD_NOT_FOUND'
    | 'GRAPH_AUTH_FAILED'
    | 'GRAPH_API_ERROR'
    | 'GRAPH_TIMEOUT'
    | 'RATE_LIMITED'
    | 'ATTACHMENT_TOO_LARGE'
    | 'MERGE_ERROR'
    | 'UNKNOWN_ERROR'
    | '';

export type BulkEmailConfig = {
    sender_label: string;
    sender_email: string;
    supported_attachment_types: string[];
    attachment_options: Array<{
        id: string;
        label: string;
        size_bytes: number;
    }>;
    templates: Array<{
        id: string;
        label: string;
        description: string;
        subject: string;
        body_html: string;
    }>;
    upload_config: BulkEmailUploadConfig;
    coordinators: BulkEmailCoordinatorOption[];
    default_mode: 'per_candidate' | 'selected_coordinator';
    default_coordinator_id: number | null;
    max_cc_recipients: number;
    max_bcc_recipients: number;
};

export type BulkEmailCustomAttachmentResponse = {
    id: number;
    filename: string;
    size_bytes: number;
    content_type: string;
    uploaded_at: string | null;
};

export type BulkEmailSentAttachment = {
    filename: string;
    size_bytes: number;
    content_type: string;
    sent_status: string;
    uploaded_at: string | null;
};

export type BulkEmailBatchStatus =
    | 'queued'
    | 'processing'
    | 'completed'
    | 'partial'
    | 'failed'
    | 'cancelled';

export type BulkEmailRecipientRowStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';

export type BulkEmailRecipientResult = {
    id: number;
    candidate_id: number;
    candidate_name?: string;
    coordinator_id: number | null;
    coordinator_name?: string;
    coordinator_email?: string;
    resolved_to_email: string;
    status: BulkEmailRecipientRowStatus;
    skip_reason: string;
    error_code: BulkEmailErrorCode;
    error_message: string;
    sent_at: string | null;
    email_log_id: number | null;
    attachments_sent?: BulkEmailSentAttachment[];
};

export type BulkEmailBatchAttachment = {
    id: number;
    filename: string;
    size_bytes: number;
    content_type: string;
    uploaded_at: string | null;
};

export type BulkEmailBatchDetail = {
    batch_id?: number;
    id: number;
    status: BulkEmailBatchStatus;
    job_id: number | null;
    merge_mode: 'per_candidate' | 'selected_coordinator';
    merge_coordinator_id: number | null;
    attachment_types: string[];
    total_count: number;
    sent_count: number;
    failed_count: number;
    skipped_count: number;
    total?: number;
    sent?: number;
    failed?: number;
    skipped?: number;
    started_at: string | null;
    finished_at: string | null;
    created_at: string;
    cc_addresses?: string[];
    bcc_addresses?: string[];
    recipients: BulkEmailRecipientResult[];
    custom_attachments?: BulkEmailBatchAttachment[];
};

export type BulkEmailSendPayload = {
    job_id?: number | null;
    subject: string;
    body_html: string;
    merge_mode: 'per_candidate' | 'selected_coordinator';
    merge_coordinator_id: number | null;
    attachment_types: string[];
    custom_attachment_ids?: number[];
    request_key: string;
    recipients: Array<{ candidate_id: number; coordinator_id?: number | null }>;
    cc_addresses?: string[];
    bcc_addresses?: string[];
};

export type BulkEmailApiError = {
    code: string;
    message: string;
};

export type BulkEmailPreviewPayload = {
    candidate_id: number;
    coordinator_id?: number | null;
    job_id?: number | null;
    subject: string;
    body_html: string;
    merge_mode: 'per_candidate' | 'selected_coordinator';
    merge_coordinator_id: number | null;
    cc_addresses?: string[];
    bcc_addresses?: string[];
};

export type BulkEmailPreviewResult = {
    subject: string;
    body_html: string;
    sender_email: string;
    recipient_email: string;
    cc_addresses?: string[];
    bcc_addresses?: string[];
};

const TERMINAL_BATCH_STATUSES: BulkEmailBatchStatus[] = [
    'completed',
    'partial',
    'failed',
    'cancelled',
];

export async function fetchBulkEmailConfig(): Promise<BulkEmailConfig> {
    const response = await apiClient.get(API_ROUTES.emails.bulkEmailConfig);
    return unwrapApiResponse<BulkEmailConfig>(response.data);
}

export async function sendBulkEmail(payload: BulkEmailSendPayload): Promise<BulkEmailBatchDetail> {
    const response = await apiClient.post(API_ROUTES.emails.bulkEmailSend, payload);
    return unwrapApiResponse<BulkEmailBatchDetail>(response.data);
}

export async function fetchBulkEmailBatch(batchId: number): Promise<BulkEmailBatchDetail> {
    const response = await apiClient.get(API_ROUTES.emails.bulkEmailBatch(batchId));
    return unwrapApiResponse<BulkEmailBatchDetail>(response.data);
}

export async function retryBulkEmailBatch(batchId: number): Promise<BulkEmailBatchDetail> {
    const response = await apiClient.post(API_ROUTES.emails.bulkEmailBatchRetry(batchId));
    return unwrapApiResponse<BulkEmailBatchDetail>(response.data);
}

export async function cancelBulkEmailBatch(batchId: number): Promise<BulkEmailBatchDetail> {
    const response = await apiClient.post(API_ROUTES.emails.bulkEmailBatchCancel(batchId));
    return unwrapApiResponse<BulkEmailBatchDetail>(response.data);
}

export async function previewBulkEmail(payload: BulkEmailPreviewPayload): Promise<BulkEmailPreviewResult> {
    const response = await apiClient.post(API_ROUTES.emails.bulkEmailPreview, payload);
    return unwrapApiResponse<BulkEmailPreviewResult>(response.data);
}

export async function uploadBulkEmailAttachment(
    file: File,
    existingAttachmentIds: number[],
    onProgress?: (progress: number) => void,
): Promise<BulkEmailCustomAttachmentResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (existingAttachmentIds.length > 0) {
        formData.append('existing_attachment_ids', existingAttachmentIds.join(','));
    }
    const response = await apiClient.post(API_ROUTES.emails.bulkEmailAttachmentUpload, formData, {
        onUploadProgress: (event) => {
            if (!event.total) return;
            onProgress?.(Math.round((event.loaded / event.total) * 100));
        },
    });
    return unwrapApiResponse<BulkEmailCustomAttachmentResponse>(response.data);
}

export async function deleteBulkEmailAttachment(attachmentId: number): Promise<void> {
    await apiClient.delete(API_ROUTES.emails.bulkEmailAttachmentDelete(attachmentId));
}

export async function pollBulkEmailBatch(
    batchId: number,
    options?: {
        intervalMs?: number;
        timeoutMs?: number;
        onProgress?: (batch: BulkEmailBatchDetail) => void;
        signal?: AbortSignal;
    },
): Promise<BulkEmailBatchDetail> {
    const intervalMs = options?.intervalMs ?? 2000;
    const timeoutMs = options?.timeoutMs ?? 600_000;
    const started = Date.now();

    while (Date.now() - started < timeoutMs) {
        if (options?.signal?.aborted) {
            throw new DOMException('Bulk email polling aborted.', 'AbortError');
        }
        const batch = await fetchBulkEmailBatch(batchId);
        options?.onProgress?.(batch);
        if (TERMINAL_BATCH_STATUSES.includes(batch.status)) {
            return batch;
        }
        await new Promise((resolve) => window.setTimeout(resolve, intervalMs));
    }

    const finalBatch = await fetchBulkEmailBatch(batchId);
    options?.onProgress?.(finalBatch);
    return finalBatch;
}

export function extractBulkEmailApiError(err: unknown): BulkEmailApiError | null {
    const responseData = (err as { response?: { data?: unknown } })?.response?.data;
    if (!responseData || typeof responseData !== 'object') return null;
    const error = (responseData as { error?: { code?: string; message?: string } }).error;
    if (!error || typeof error !== 'object') return null;
    const code = typeof error.code === 'string' ? error.code : '';
    const message =
        code === EMAIL_NOT_CONFIGURED_ERROR_CODE
            ? EMAIL_NOT_CONFIGURED_USER_MESSAGE
            : typeof error.message === 'string'
              ? error.message
              : getApiError(err);
    if (!code && !message) return null;
    return { code, message };
}

export function isBulkEmailNetworkError(err: unknown): boolean {
    const e = err as { response?: { status?: number }; code?: string; message?: string };
    if (!e?.response) {
        const code = e?.code ?? '';
        const message = (e?.message ?? '').toLowerCase();
        return (
            code === 'ERR_NETWORK' ||
            code === 'ECONNABORTED' ||
            message.includes('network error') ||
            message.includes('failed to fetch')
        );
    }
    return e.response.status === 0;
}

export { getApiError };
