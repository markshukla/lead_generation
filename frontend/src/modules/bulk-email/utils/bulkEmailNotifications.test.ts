import { describe, expect, it } from 'vitest';
import type { BulkEmailBatchDetail } from '@/modules/bulk-email/services/bulkEmailService';
import {
    resolveBulkEmailApiError,
    resolveBulkEmailErrorCode,
} from '@/modules/bulk-email/utils/bulkEmailErrorHandling';
import { buildBulkEmailOutcomeToast } from '@/modules/bulk-email/utils/bulkEmailNotifications';

function makeBatch(overrides: Partial<BulkEmailBatchDetail> = {}): BulkEmailBatchDetail {
    return {
        id: 1,
        status: 'completed',
        job_id: null,
        merge_mode: 'per_candidate',
        merge_coordinator_id: null,
        attachment_types: [],
        total_count: 1,
        sent_count: 1,
        failed_count: 0,
        skipped_count: 0,
        started_at: null,
        finished_at: null,
        created_at: '2026-07-23T00:00:00Z',
        recipients: [
            {
                id: 1,
                candidate_id: 10,
                coordinator_id: null,
                resolved_to_email: 'test@example.com',
                status: 'sent',
                skip_reason: '',
                error_code: '',
                error_message: '',
                sent_at: '2026-07-23T00:00:00Z',
                email_log_id: 1,
            },
        ],
        ...overrides,
    };
}

describe('buildBulkEmailOutcomeToast', () => {
    it('shows success only when batch completed with zero failures', () => {
        const toast = buildBulkEmailOutcomeToast(makeBatch());
        expect(toast.type).toBe('success');
        expect(toast.message).toBe('Email sent successfully.');
        expect(toast.description).toBe('Sent: 1\nFailed: 0\nSkipped: 0');
    });

    it('does not show success when any recipient failed', () => {
        const toast = buildBulkEmailOutcomeToast(
            makeBatch({
                status: 'failed',
                sent_count: 0,
                failed_count: 1,
                recipients: [
                    {
                        id: 1,
                        candidate_id: 10,
                        coordinator_id: null,
                        resolved_to_email: 'test@example.com',
                        status: 'failed',
                        skip_reason: '',
                        error_code: 'GRAPH_AUTH_FAILED',
                        error_message: 'Unable to authenticate with Microsoft Graph.',
                        sent_at: null,
                        email_log_id: null,
                    },
                ],
            }),
        );
        expect(toast.type).toBe('error');
        expect(toast.message).toBe('Unable to authenticate with Microsoft Graph.');
        expect(toast.description).toBe('Sent: 0\nFailed: 1\nSkipped: 0');
    });

    it('shows partial batch as error with counts', () => {
        const toast = buildBulkEmailOutcomeToast(
            makeBatch({
                status: 'partial',
                sent_count: 1,
                failed_count: 1,
                total_count: 2,
                recipients: [
                    {
                        id: 1,
                        candidate_id: 10,
                        coordinator_id: null,
                        resolved_to_email: 'ok@example.com',
                        status: 'sent',
                        skip_reason: '',
                        error_code: '',
                        error_message: '',
                        sent_at: '2026-07-23T00:00:00Z',
                        email_log_id: 1,
                    },
                    {
                        id: 2,
                        candidate_id: 11,
                        coordinator_id: null,
                        resolved_to_email: 'bad@example.com',
                        status: 'failed',
                        skip_reason: '',
                        error_code: 'INVALID_EMAIL',
                        error_message: 'Candidate email address is invalid.',
                        sent_at: null,
                        email_log_id: null,
                    },
                ],
            }),
        );
        expect(toast.type).toBe('error');
        expect(toast.message).toBe('Candidate email address is invalid.');
        expect(toast.description).toContain('Failed: 1');
    });
});

describe('resolveBulkEmailErrorCode', () => {
    it('prefers backend message over generic mapping', () => {
        expect(
            resolveBulkEmailErrorCode('GRAPH_AUTH_FAILED', 'Custom admin message from API.'),
        ).toBe('Custom admin message from API.');
    });

    it('falls back to mapped message when backend message is empty', () => {
        expect(resolveBulkEmailErrorCode('GRAPH_AUTH_FAILED', '')).toContain('Microsoft Graph');
    });
});

describe('resolveBulkEmailApiError', () => {
    it('maps network errors', () => {
        const resolved = resolveBulkEmailApiError({ code: 'ERR_NETWORK', message: 'Network Error' });
        expect(resolved.code).toBe('NETWORK_ERROR');
        expect(resolved.message).toContain('Unable to connect');
    });

    it('maps expired JWT', () => {
        const resolved = resolveBulkEmailApiError({
            response: { status: 401, data: { detail: 'Unauthorized' } },
        });
        expect(resolved.code).toBe('TOKEN_EXPIRED');
    });

    it('maps server 500 errors', () => {
        const resolved = resolveBulkEmailApiError({
            response: { status: 500, data: { success: false, error: { message: 'Internal error' } } },
        });
        expect(resolved.code).toBe('SERVER_ERROR');
        expect(resolved.message).toBe('Internal error');
    });

    it('maps validation errors with field messages', () => {
        const resolved = resolveBulkEmailApiError({
            response: {
                status: 400,
                data: {
                    success: false,
                    error: {
                        code: 'VALIDATION_ERROR',
                        message: 'Invalid payload',
                        fields: { subject: 'This field may not be blank.' },
                    },
                },
            },
        });
        expect(resolved.code).toBe('VALIDATION_ERROR');
        expect(resolved.message).toContain('subject');
    });

    it('maps attachment too large via 413', () => {
        const resolved = resolveBulkEmailApiError({
            response: { status: 413, data: 'Payload Too Large' },
        });
        expect(resolved.code).toBe('ATTACHMENT_TOO_LARGE');
    });

    it('maps network timeout errors', () => {
        const resolved = resolveBulkEmailApiError({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' });
        expect(resolved.code).toBe('GRAPH_TIMEOUT');
    });

    it('maps graph auth API errors', () => {
        const resolved = resolveBulkEmailApiError({
            response: {
                status: 503,
                data: {
                    success: false,
                    error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Service unavailable' },
                },
            },
        });
        expect(resolved.message).toBeTruthy();
    });
});
