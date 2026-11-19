import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { JobNotesCell } from '@/modules/jobs/components/JobNotesCell';
import { BestMatchNotesCell } from '@/modules/jobs/components/BestMatchNotesCell';

// This repo does not enable vitest globals, so Testing Library's auto-cleanup
// is never registered; without this, renders leak between tests.
afterEach(() => {
    cleanup();
});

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
        expect(screen.getByRole('button', { name: /add a note for jordan lee/i })).toHaveTextContent(
            'Strong React background',
        );
    });

    it('shows all candidate notes with dates on hover', async () => {
        const notes = [
            { id: 2, user: 1, lead: null, candidate: 42, job_description: null, note: 'Offer sent', created_at: '2026-11-05T10:00:00Z', updated_at: '2026-11-05T10:00:00Z' },
            { id: 1, user: 1, lead: null, candidate: 42, job_description: null, note: 'First call', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z' },
        ];
        render(<BestMatchNotesCell candidateId={42} candidateName="Jordan Lee" preview="Offer sent" notes={notes} />);

        fireEvent.mouseEnter(screen.getByRole('button', { name: /add a note for jordan lee/i }).parentElement!);
        const tooltip = await screen.findByTestId('notes-history-tooltip');
        expect(tooltip).toHaveTextContent('2 notes');
        expect(tooltip.textContent!.indexOf('Offer sent')).toBeLessThan(tooltip.textContent!.indexOf('First call'));
        expect(tooltip.querySelectorAll('time')).toHaveLength(2);
    });

    it('shows placeholder when candidate note preview is empty', () => {
        render(<BestMatchNotesCell candidateId={42} preview="" />);
        expect(screen.getByText('—')).toBeInTheDocument();
    });
});

describe('BestMatchNotesCell click handling', () => {
    it('does nothing on a single click', () => {
        const onQuickAddNote = vi.fn();
        render(
            <BestMatchNotesCell
                candidateId={42}
                candidateName="Jordan Lee"
                preview="Note"
                onQuickAddNote={onQuickAddNote}
            />,
        );

        fireEvent.click(screen.getByRole('button'));
        expect(onQuickAddNote).not.toHaveBeenCalled();
    });

    it('does not let a click reach the row behind it', () => {
        const onRowClick = vi.fn();
        render(
            <table>
                <tbody>
                    <tr onClick={onRowClick}>
                        <td>
                            <BestMatchNotesCell candidateId={42} candidateName="Jordan Lee" preview="Note" />
                        </td>
                    </tr>
                </tbody>
            </table>,
        );

        fireEvent.click(screen.getByRole('button'));
        expect(onRowClick).not.toHaveBeenCalled();
    });

    it('opens the add-note popup on double click', () => {
        const onQuickAddNote = vi.fn();
        render(
            <BestMatchNotesCell
                candidateId={42}
                candidateName="Jordan Lee"
                preview="Note"
                onQuickAddNote={onQuickAddNote}
            />,
        );

        fireEvent.doubleClick(screen.getByRole('button'));
        expect(onQuickAddNote).toHaveBeenCalledTimes(1);
    });

    it('allows adding the first note by double-clicking an empty cell', () => {
        const onQuickAddNote = vi.fn();
        render(
            <BestMatchNotesCell
                candidateId={42}
                candidateName="Jordan Lee"
                preview=""
                onQuickAddNote={onQuickAddNote}
            />,
        );

        fireEvent.doubleClick(screen.getByRole('button', { name: /add a note for jordan lee/i }));
        expect(onQuickAddNote).toHaveBeenCalledTimes(1);
    });
});
