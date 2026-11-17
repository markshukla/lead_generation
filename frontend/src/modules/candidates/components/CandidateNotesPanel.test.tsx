import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EntityNote } from '@/modules/notes/services/notesService';
import { CandidateNotesPanel } from '@/modules/candidates/components/CandidateNotesPanel';

let mockNotes: EntityNote[] = [];
const mockCreateNote = vi.fn();
const mockUpdateNote = vi.fn();
const mockDeleteNote = vi.fn();

vi.mock('@/modules/notes/hooks/useNotes', () => ({
    useNotes: () => ({
        notes: mockNotes,
        isLoading: false,
        isSaving: false,
        isDeleting: false,
        createNote: mockCreateNote,
        updateNote: mockUpdateNote,
        deleteNote: mockDeleteNote,
    }),
}));

function makeNote(partial: Partial<EntityNote> = {}): EntityNote {
    return {
        id: 1,
        user: 1,
        lead: null,
        client: null,
        candidate: 99,
        job_description: null,
        note: 'Original note',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        ...partial,
    };
}

describe('CandidateNotesPanel', () => {
    beforeEach(() => {
        mockNotes = [makeNote()];
        mockCreateNote.mockReset();
        mockUpdateNote.mockReset();
        mockDeleteNote.mockReset();
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
            cb(0);
            return 0;
        });
    });

    afterEach(() => {
        cleanup();
    });

    it('clears unsaved state after a successful note update with a full note payload', async () => {
        mockUpdateNote.mockImplementation(async ({ noteId, note }: { noteId: number; note: string }) => {
            const updated = makeNote({
                id: noteId,
                note,
                updated_at: '2026-02-01T00:00:00Z',
            });
            mockNotes = [updated];
            return updated;
        });

        const { rerender } = render(
            <CandidateNotesPanel candidateId={99} actionsPlacement="embedded" />,
        );

        fireEvent.click(screen.getByRole('button', { name: /edit selected note/i }));
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Updated note text' } });
        expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /save note/i }));

        await waitFor(() => {
            expect(mockUpdateNote).toHaveBeenCalledWith({ noteId: 1, note: 'Updated note text' });
        });

        rerender(<CandidateNotesPanel candidateId={99} actionsPlacement="embedded" />);

        await waitFor(() => {
            expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
        });
        expect(screen.getByText('Updated note text')).toBeInTheDocument();
    });

    it('preserves unsaved text and shows the backend failure message when save fails', async () => {
        mockUpdateNote.mockRejectedValue({
            response: {
                status: 500,
                data: { success: false },
            },
        });

        render(<CandidateNotesPanel candidateId={99} actionsPlacement="embedded" />);

        fireEvent.click(screen.getByRole('button', { name: /edit selected note/i }));
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Still unsaved' } });
        fireEvent.click(screen.getByRole('button', { name: /save note/i }));

        await waitFor(() => {
            expect(screen.getByRole('alert')).toHaveTextContent(
                'The server could not save this change. Please try again.',
            );
        });
        expect(screen.getByDisplayValue('Still unsaved')).toBeInTheDocument();
        expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    });
});
