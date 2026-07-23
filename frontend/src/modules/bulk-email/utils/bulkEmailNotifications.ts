import type { BulkEmailBatchDetail } from '@/modules/bulk-email/services/bulkEmailService';
import {
    extractPrimaryBatchFailure,
    resolveBulkEmailErrorCode,
} from '@/modules/bulk-email/utils/bulkEmailErrorHandling';

export type BulkEmailToastAction = {
    label: string;
    onClick: () => void;
};

export type BulkEmailToastPayload = {
    type: 'success' | 'warning' | 'error' | 'message';
    message: string;
    description?: string;
    action?: BulkEmailToastAction;
};

function formatBatchCounts(batch: BulkEmailBatchDetail): string {
    const sent = batch.sent_count ?? batch.sent ?? 0;
    const failed = batch.failed_count ?? batch.failed ?? 0;
    const skipped = batch.skipped_count ?? batch.skipped ?? 0;
    return `Sent: ${sent}\nFailed: ${failed}\nSkipped: ${skipped}`;
}

function isFullySuccessfulBatch(batch: BulkEmailBatchDetail): boolean {
    const failed = batch.failed_count ?? batch.failed ?? 0;
    return batch.status === 'completed' && failed === 0;
}

export function buildBulkEmailOutcomeToast(
    batch: BulkEmailBatchDetail,
    onViewReport?: () => void,
): BulkEmailToastPayload {
    const countsDescription = formatBatchCounts(batch);

    if (batch.status === 'cancelled') {
        return {
            type: 'message',
            message: 'Bulk email batch was cancelled.',
            description: countsDescription,
        };
    }

    if (isFullySuccessfulBatch(batch)) {
        return {
            type: 'success',
            message: 'Email sent successfully.',
            description: countsDescription,
        };
    }

    const failure = extractPrimaryBatchFailure(batch);
    const failed = batch.failed_count ?? batch.failed ?? 0;

    if (failed > 0 || batch.status === 'failed' || batch.status === 'partial') {
        const errorMessage = resolveBulkEmailErrorCode(failure?.code, failure?.message);
        return {
            type: 'error',
            message: errorMessage,
            description: countsDescription,
            action: onViewReport ? { label: 'View Report', onClick: onViewReport } : undefined,
        };
    }

    return {
        type: 'message',
        message: `Batch status: ${batch.status}.`,
        description: countsDescription,
    };
}

export function buildBulkEmailApiErrorToast(resolved: {
    message: string;
}): BulkEmailToastPayload {
    return {
        type: 'error',
        message: resolved.message,
    };
}

/** @deprecated Use buildBulkEmailApiErrorToast via resolveBulkEmailApiError */
export function buildBulkEmailNetworkErrorToast(): BulkEmailToastPayload {
    return {
        type: 'error',
        message: 'Unable to connect to the server.',
    };
}

/** @deprecated Use buildBulkEmailApiErrorToast via resolveBulkEmailApiError */
export function buildBulkEmailGraphErrorToast(): BulkEmailToastPayload {
    return {
        type: 'error',
        message:
            'Unable to authenticate with Microsoft Graph. Please contact your administrator.',
    };
}

/** @deprecated Prefer resolveBulkEmailApiError */
export function isGraphRelatedApiError(code: string | undefined): boolean {
    if (!code) return false;
    return code.startsWith('GRAPH_') || code === 'RATE_LIMITED';
}
