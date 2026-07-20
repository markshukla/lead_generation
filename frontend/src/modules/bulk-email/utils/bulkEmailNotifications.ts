import type { BulkEmailBatchDetail } from '@/modules/bulk-email/services/bulkEmailService';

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

export function buildBulkEmailOutcomeToast(
    batch: BulkEmailBatchDetail,
    onViewReport?: () => void,
): BulkEmailToastPayload {
    const total = batch.total_count ?? batch.total ?? 0;
    const sent = batch.sent_count ?? batch.sent ?? 0;
    const failed = batch.failed_count ?? batch.failed ?? 0;
    const skipped = batch.skipped_count ?? batch.skipped ?? 0;

    if (batch.status === 'completed') {
        return {
            type: 'success',
            message: `${sent} email${sent === 1 ? '' : 's'} sent successfully.`,
        };
    }

    if (batch.status === 'partial') {
        const parts = [`${sent} email${sent === 1 ? '' : 's'} sent successfully.`];
        if (failed > 0) {
            parts.push(`${failed} email${failed === 1 ? '' : 's'} could not be delivered.`);
        }
        if (skipped > 0) {
            parts.push(`${skipped} recipient${skipped === 1 ? '' : 's'} skipped.`);
        }
        return {
            type: 'warning',
            message: parts[0],
            description: parts.slice(1).join(' '),
            action:
                onViewReport && (failed > 0 || skipped > 0)
                    ? { label: 'View Report', onClick: onViewReport }
                    : undefined,
        };
    }

    if (batch.status === 'failed') {
        return {
            type: 'error',
            message: 'Bulk email could not be completed.',
            description:
                sent > 0
                    ? `${sent} sent, ${failed} failed${skipped > 0 ? `, ${skipped} skipped` : ''}.`
                    : 'No emails were sent.',
            action: onViewReport ? { label: 'View Report', onClick: onViewReport } : undefined,
        };
    }

    if (batch.status === 'cancelled') {
        return {
            type: 'message',
            message: 'Bulk email batch was cancelled.',
        };
    }

    return {
        type: 'message',
        message: `Batch status: ${batch.status}.`,
        description: total > 0 ? `${sent} sent, ${failed} failed, ${skipped} skipped.` : undefined,
    };
}

export function buildBulkEmailNetworkErrorToast(): BulkEmailToastPayload {
    return {
        type: 'error',
        message: 'Unable to contact the server.',
        description: 'Please try again.',
    };
}

export function buildBulkEmailGraphErrorToast(): BulkEmailToastPayload {
    return {
        type: 'error',
        message: 'Unable to send email.',
        description: 'Microsoft Outlook service is temporarily unavailable.',
    };
}

export function isGraphRelatedApiError(code: string | undefined): boolean {
    if (!code) return false;
    return code.startsWith('GRAPH_') || code === 'RATE_LIMITED';
}
