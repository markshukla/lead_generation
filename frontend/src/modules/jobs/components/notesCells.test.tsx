import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { JobNotesCell } from '@/modules/jobs/components/JobNotesCell';
import { BestMatchNotesCell } from '@/modules/jobs/components/BestMatchNotesCell';

describe('notes table cells', () => {
    it('renders job note preview text', () => {
        render(
            <JobNotesCell
                jobId={1}
                jobTitle="Backend Engineer"
                preview="Client prefers immediate joiners"
            />,
        );
        expect(screen.getByRole('button', { name: /view notes for backend engineer/i })).toHaveTextContent(
            'Client prefers immediate joiners',
        );
    });

    it('renders candidate note preview in shortlist table', () => {
        render(
            <BestMatchNotesCell
                candidateId={42}
                candidateName="Jordan Lee"
                preview="Strong React background"
            />,
        );
        expect(screen.getByRole('button', { name: /view notes for jordan lee/i })).toHaveTextContent(
            'Strong React background',
        );
    });

    it('shows placeholder when candidate note preview is empty', () => {
        render(<BestMatchNotesCell candidateId={42} preview="" />);
        expect(screen.getByText('—')).toBeInTheDocument();
    });
});
