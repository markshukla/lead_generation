import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BulkEmailReportDialog } from '@/modules/bulk-email/components/BulkEmailReportDialog';

vi.mock('@/components/ui/ModalBackdrop', () => ({
    ModalBackdrop: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

describe('BulkEmailReportDialog', () => {
    it('renders recipient error codes and retry action', () => {
        const onRetryFailed = vi.fn();
        render(
            <BulkEmailReportDialog
                open
                onClose={() => undefined}
                onRetryFailed={onRetryFailed}
                batch={{
                    id: 42,
                    status: 'failed',
                    job_id: null,
                    merge_mode: 'per_candidate',
                    merge_coordinator_id: null,
                    attachment_types: [],
                    total_count: 1,
                    sent_count: 0,
                    failed_count: 1,
                    skipped_count: 0,
                    started_at: null,
                    finished_at: '2026-07-16T06:30:00Z',
                    created_at: '2026-07-16T06:00:00Z',
                    recipients: [
                        {
                            id: 1,
                            candidate_id: 99,
                            candidate_name: 'Alice',
                            coordinator_id: null,
                            resolved_to_email: 'alice@example.com',
                            status: 'failed',
                            skip_reason: '',
                            error_code: 'GRAPH_TIMEOUT',
                            error_message: 'Microsoft Graph request timed out. Please try again.',
                            sent_at: null,
                            email_log_id: null,
                        },
                    ],
                }}
            />,
        );

        expect(screen.getByText(/GRAPH_TIMEOUT/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /retry failed/i }));
        expect(onRetryFailed).toHaveBeenCalledTimes(1);
    });

    it('shows batch-level CC and BCC recipients', () => {
        render(
            <BulkEmailReportDialog
                open
                onClose={() => undefined}
                batch={{
                    id: 43,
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
                    finished_at: '2026-07-16T06:30:00Z',
                    created_at: '2026-07-16T06:00:00Z',
                    cc_addresses: ['manager@company.com'],
                    bcc_addresses: ['audit@company.com'],
                    recipients: [],
                }}
            />,
        );

        expect(screen.getByText('manager@company.com')).toBeInTheDocument();
        expect(screen.getByText('audit@company.com')).toBeInTheDocument();
    });
});
