import {
    extractValidationFieldErrors,
    getApiError,
} from '@/lib/apiUtils';
import {
    extractBulkEmailApiError,
    isBulkEmailNetworkError,
    type BulkEmailBatchDetail,
    type BulkEmailErrorCode,
} from '@/modules/bulk-email/services/bulkEmailService';

/** Default user-facing messages keyed by backend error code. */
export const BULK_EMAIL_ERROR_MESSAGES: Record<string, string> = {
    GRAPH_AUTH_FAILED:
        'Unable to authenticate with Microsoft Graph. Please contact your administrator.',
    TOKEN_EXPIRED: 'Your session has expired. Please login again.',
    INVALID_EMAIL: 'Candidate email address is invalid.',
    ATTACHMENT_TOO_LARGE: 'Attachment exceeds the maximum allowed size.',
    GRAPH_PERMISSION_DENIED: 'Microsoft Graph permission denied.',
    NETWORK_ERROR: 'Unable to connect to the server.',
    SERVER_ERROR: 'Something went wrong. Please try again later.',
    VALIDATION_ERROR: 'Please fix the highlighted fields and try again.',
    EMAIL_NOT_CONFIGURED: 'The email service is temporarily unavailable. Please contact your administrator.',
    GRAPH_API_ERROR: 'Microsoft Outlook service is temporarily unavailable.',
    GRAPH_TIMEOUT: 'Microsoft Graph request timed out. Please try again.',
    RATE_LIMITED: 'Microsoft Graph rate limit reached. Please try again later.',
    UNKNOWN_ERROR: 'Something went wrong. Please try again later.',
};

export type BulkEmailResolvedError = {
    code: string;
    message: string;
    fieldMessages?: Record<string, string>;
};

export function resolveBulkEmailErrorCode(
    code: BulkEmailErrorCode | string | undefined,
    backendMessage?: string,
): string {
    const trimmedBackend = backendMessage?.trim();
    if (trimmedBackend) {
        return trimmedBackend;
    }
    if (code && BULK_EMAIL_ERROR_MESSAGES[code]) {
        return BULK_EMAIL_ERROR_MESSAGES[code];
    }
    return BULK_EMAIL_ERROR_MESSAGES.UNKNOWN_ERROR;
}

function isRequestTimeoutError(error: unknown): boolean {
    const e = error as { code?: string; message?: string };
    const code = e?.code ?? '';
    const message = (e?.message ?? '').toLowerCase();
    return code === 'ECONNABORTED' || /timeout/i.test(message);
}

export function extractPrimaryBatchFailure(batch: BulkEmailBatchDetail): {
    code: BulkEmailErrorCode | string;
    message: string;
} | null {
    const failed = batch.recipients.filter((row) => row.status === 'failed');
    if (failed.length === 0) {
        return null;
    }
    const first = failed[0];
    return {
        code: first.error_code || 'UNKNOWN_ERROR',
        message: first.error_message?.trim() || '',
    };
}

export function resolveBulkEmailApiError(error: unknown): BulkEmailResolvedError {
    if (isRequestTimeoutError(error)) {
        return { code: 'GRAPH_TIMEOUT', message: BULK_EMAIL_ERROR_MESSAGES.GRAPH_TIMEOUT };
    }

    if (isBulkEmailNetworkError(error)) {
        return { code: 'NETWORK_ERROR', message: BULK_EMAIL_ERROR_MESSAGES.NETWORK_ERROR };
    }

    const loose = error as { response?: { status?: number; data?: unknown } };
    const status = loose.response?.status;

    if (status === 401) {
        return { code: 'TOKEN_EXPIRED', message: BULK_EMAIL_ERROR_MESSAGES.TOKEN_EXPIRED };
    }

    if (status === 500 || status === 502 || status === 503 || status === 504) {
        const backendMessage = getApiError(error);
        const isGeneric =
            !backendMessage ||
            backendMessage === 'An unexpected error occurred. Please try again.' ||
            backendMessage === 'The service is temporarily unavailable. Please try again in a moment.';
        return {
            code: 'SERVER_ERROR',
            message: isGeneric ? BULK_EMAIL_ERROR_MESSAGES.SERVER_ERROR : backendMessage,
        };
    }

    const apiError = extractBulkEmailApiError(error);
    const fieldMessages = extractValidationFieldErrors(loose.response?.data);

    if (apiError?.code === 'VALIDATION_ERROR' || Object.keys(fieldMessages).length > 0) {
        const fieldSummary = Object.entries(fieldMessages)
            .map(([field, msg]) => (field === 'general' ? msg : `${field}: ${msg}`))
            .join('; ');
        return {
            code: 'VALIDATION_ERROR',
            message: fieldSummary || apiError?.message || BULK_EMAIL_ERROR_MESSAGES.VALIDATION_ERROR,
            fieldMessages,
        };
    }

    if (apiError?.code) {
        return {
            code: apiError.code,
            message: resolveBulkEmailErrorCode(apiError.code, apiError.message),
        };
    }

    const fallback = getApiError(error);
    if (loose.response?.status === 413) {
        return {
            code: 'ATTACHMENT_TOO_LARGE',
            message: BULK_EMAIL_ERROR_MESSAGES.ATTACHMENT_TOO_LARGE,
        };
    }

    return {
        code: 'UNKNOWN_ERROR',
        message: fallback || BULK_EMAIL_ERROR_MESSAGES.UNKNOWN_ERROR,
    };
}

export function logBulkEmailError(context: string, error: unknown): void {
    console.error(`[BulkEmail] ${context}`, error);
}
