import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CandidateStatusSelect } from '@/modules/candidates/components/CandidateStatusSelect';

vi.mock('@/modules/candidates/hooks/usePatchCandidate', () => ({
    usePatchCandidate: () => ({
        mutate: vi.fn(),
        isPending: false,
    }),
}));

describe('CandidateStatusSelect', () => {
    it('hides excluded statuses from the dropdown while keeping the current badge', async () => {
        const user = userEvent.setup();
        render(
            <CandidateStatusSelect
                candidateId={1}
                status="new"
                excludeStatusValues={['new', 'contacted', 'responded', 'offer']}
            />,
        );

        expect(screen.getByRole('button', { name: 'Candidate status' })).toHaveTextContent('New');

        await user.click(screen.getByRole('button', { name: 'Candidate status' }));

        expect(screen.queryByRole('option', { name: 'New' })).not.toBeInTheDocument();
        expect(screen.queryByRole('option', { name: 'Contacted' })).not.toBeInTheDocument();
        expect(screen.queryByRole('option', { name: 'Responded' })).not.toBeInTheDocument();
        expect(screen.queryByRole('option', { name: 'Offer' })).not.toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Screening' })).toBeInTheDocument();
    });
});
