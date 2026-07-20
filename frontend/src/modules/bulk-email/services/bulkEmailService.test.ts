import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fetchBulkEmailBatch,
    pollBulkEmailBatch,
    sendBulkEmail,
} from '@/modules/bulk-email/services/bulkEmailService';

vi.mock('@/services/apiClient', () => ({
    apiClient: {
        get: vi.fn(),
        post: vi.fn(),
    },
}));

vi.mock('@/lib/apiUtils', () => ({
    unwrapApiResponse: <T>(data: { data: T }) => data.data,
    getApiError: () => 'error',
}));

import { apiClient } from '@/services/apiClient';

const terminalBatch = {
    id: 99,
    status: 'completed' as const,
    job_id: null,
    merge_mode: 'selected_coordinator' as const,
    merge_coordinator_id: 1,
    attachment_types: [],
    total_count: 1,
    sent_count: 1,
    failed_count: 0,
    skipped_count: 0,
    started_at: null,
    finished_at: '2026-07-16T06:01:00Z',
    created_at: '2026-07-16T06:00:00Z',
    recipients: [],
};

describe('pollBulkEmailBatch', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.mocked(apiClient.get).mockReset();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('polls until a terminal batch status is returned', async () => {
        vi.mocked(apiClient.get)
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    data: { ...terminalBatch, status: 'processing' },
                },
            })
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    data: terminalBatch,
                },
            });

        const progress = vi.fn();
        const pollPromise = pollBulkEmailBatch(99, {
            intervalMs: 1000,
            onProgress: progress,
        });

        await vi.advanceTimersByTimeAsync(1000);
        const result = await pollPromise;

        expect(result.status).toBe('completed');
        expect(progress).toHaveBeenCalledTimes(2);
        expect(apiClient.get).toHaveBeenCalledTimes(2);
    });

    it('returns the latest batch when polling times out', async () => {
        vi.mocked(apiClient.get).mockResolvedValue({
            data: {
                success: true,
                data: { ...terminalBatch, status: 'processing' },
            },
        });

        const resultPromise = pollBulkEmailBatch(99, {
            intervalMs: 100,
            timeoutMs: 250,
        });

        await vi.advanceTimersByTimeAsync(300);
        const result = await resultPromise;

        expect(result.status).toBe('processing');
        expect(fetchBulkEmailBatch).toBeDefined();
    });
});

describe('sendBulkEmail', () => {
    beforeEach(() => {
        vi.mocked(apiClient.post).mockReset();
    });

    it('includes cc and bcc addresses in the send payload', async () => {
        vi.mocked(apiClient.post).mockResolvedValue({
            data: {
                success: true,
                data: {
                    batch_id: 7,
                    ...terminalBatch,
                    cc_addresses: ['manager@company.com'],
                    bcc_addresses: ['audit@company.com'],
                },
            },
        });

        await sendBulkEmail({
            subject: 'Hello',
            body_html: '<p>Hi</p>',
            merge_mode: 'selected_coordinator',
            merge_coordinator_id: 1,
            attachment_types: [],
            request_key: 'send-cc-bcc',
            recipients: [{ candidate_id: 10 }],
            cc_addresses: ['manager@company.com'],
            bcc_addresses: ['audit@company.com'],
        });

        expect(apiClient.post).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                cc_addresses: ['manager@company.com'],
                bcc_addresses: ['audit@company.com'],
            }),
        );
    });
});
