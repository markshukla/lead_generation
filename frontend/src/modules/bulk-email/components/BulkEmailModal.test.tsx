import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BulkEmailModal } from '@/modules/bulk-email/components/BulkEmailModal';

vi.mock('@/modules/bulk-email/pages/BulkEmailPage', () => ({
    BulkEmailPage: () => <div data-testid="bulk-email-page">Bulk Email Page</div>,
}));

describe('BulkEmailModal', () => {
    it('renders the bulk email workspace when open', () => {
        render(<BulkEmailModal open onOpenChange={() => undefined} launch={null} />);
        expect(screen.getByTestId('bulk-email-page')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: /close send bulk email/i }).length).toBeGreaterThan(0);
    });
});
