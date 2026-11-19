import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { QuickAddNoteDialog } from '@/modules/notes/components/QuickAddNoteDialog';
import type { EntityNote } from '@/modules/notes/services/notesService';

const createNote = vi.hoisted(() => vi.fn());
const updateNote = vi.hoisted(() => vi.fn());
const notesState = vi.hoisted(() => ({ notes: [] as EntityNote[] }));

vi.mock('@/modules/notes/hooks/useNotes', () => ({
    useNotes: () => ({
        notes: notesState.notes,
        isLoading: false,
        createNote,
        updateNote,
        isCreating: false,
        isUpdating: false,
    }),
}));

function makeNote(id: number, note: string, created_at: string, updated_at = created_at): EntityNote {
    return { id, user: 1, lead: null, candidate: 42, job_description: null, note, created_at, updated_at };
}

function renderDialog(open = true, candidateId: number | null = 42) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = vi.fn();
    render(
        <QueryClientProvider client={client}>
            <QuickAddNoteDialog
                open={open}
                candidateId={candidateId}
                candidateName="Jordan Lee"
                onClose={onClose}
            />
        </QueryClientProvider>,
    );
    return { onClose };
}

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    notesState.notes = [];
});

describe('QuickAddNoteDialog', () => {
    it('renders nothing when closed', () => {
        renderDialog(false);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('renders nothing without a candidate', () => {
        renderDialog(true, null);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('shows the candidate name and an empty draft', () => {
        renderDialog();
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByText('Jordan Lee')).toBeInTheDocument();
        expect(screen.getByLabelText('Note')).toHaveValue('');
    });

    it('disables Save until something is typed', () => {
        renderDialog();
        const save = screen.getByRole('button', { name: /save note/i });
        expect(save).toBeDisabled();

        fireEvent.change(screen.getByLabelText('Note'), { target: { value: '  ' } });
        expect(save).toBeDisabled();

        fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Strong interview' } });
        expect(save).toBeEnabled();
    });

    it('saves the trimmed note, clears the draft and stays open', async () => {
        createNote.mockResolvedValue({ id: 1, note: 'Strong interview' });
        const { onClose } = renderDialog();

        fireEvent.change(screen.getByLabelText('Note'), { target: { value: '  Strong interview  ' } });
        fireEvent.click(screen.getByRole('button', { name: /save note/i }));

        await waitFor(() => expect(createNote).toHaveBeenCalledWith('Strong interview'));
        await waitFor(() => expect(screen.getByLabelText('Note')).toHaveValue(''));
        expect(onClose).not.toHaveBeenCalled();
    });

    it('lists previous notes newest first with their dates', () => {
        notesState.notes = [
            makeNote(1, 'First call went well', '2026-11-01T10:00:00Z'),
            makeNote(2, 'Sent offer details', '2026-11-05T10:00:00Z'),
        ];
        renderDialog();

        expect(screen.getByText('Previous notes (2)')).toBeInTheDocument();
        const items = screen.getAllByTestId('previous-note');
        expect(items[0]).toHaveTextContent('Sent offer details');
        expect(items[1]).toHaveTextContent('First call went well');
        expect(items[0].querySelector('time')).toHaveAttribute('dateTime', '2026-11-05T10:00:00Z');
    });

    it('marks notes edited after creation', () => {
        notesState.notes = [makeNote(1, 'Updated thought', '2026-11-01T10:00:00Z', '2026-11-02T10:00:00Z')];
        renderDialog();
        expect(screen.getByTestId('previous-note')).toHaveTextContent('edited');
    });

    it('shows an empty state when there are no previous notes', () => {
        renderDialog();
        expect(screen.getByText('No notes yet.')).toBeInTheDocument();
    });

    it('edits a previous note inline', async () => {
        notesState.notes = [makeNote(7, 'Old text', '2026-11-01T10:00:00Z')];
        updateNote.mockResolvedValue(makeNote(7, 'New text', '2026-11-01T10:00:00Z', '2026-11-03T10:00:00Z'));
        renderDialog();

        fireEvent.click(screen.getByRole('button', { name: /edit note/i }));
        const editor = screen.getByLabelText('Edit note');
        expect(editor).toHaveValue('Old text');
        const saveChanges = screen.getByRole('button', { name: /save changes/i });
        expect(saveChanges).toBeDisabled();

        fireEvent.change(editor, { target: { value: '  New text ' } });
        fireEvent.click(saveChanges);

        await waitFor(() => expect(updateNote).toHaveBeenCalledWith({ noteId: 7, note: 'New text' }));
        await waitFor(() => expect(screen.queryByLabelText('Edit note')).toBeNull());
    });

    it('Escape cancels an inline edit before closing', () => {
        notesState.notes = [makeNote(7, 'Old text', '2026-11-01T10:00:00Z')];
        const { onClose } = renderDialog();

        fireEvent.click(screen.getByRole('button', { name: /edit note/i }));
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByLabelText('Edit note')).toBeNull();
        expect(onClose).not.toHaveBeenCalled();

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('saves on Ctrl+Enter', async () => {
        createNote.mockResolvedValue({ id: 1, note: 'Quick note' });
        renderDialog();

        const textarea = screen.getByLabelText('Note');
        fireEvent.change(textarea, { target: { value: 'Quick note' } });
        fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });

        await waitFor(() => expect(createNote).toHaveBeenCalledWith('Quick note'));
    });

    it('keeps the draft and stays open when saving fails', async () => {
        createNote.mockRejectedValue(new Error('nope'));
        const { onClose } = renderDialog();

        fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Unsaved thought' } });
        fireEvent.click(screen.getByRole('button', { name: /save note/i }));

        await waitFor(() => expect(createNote).toHaveBeenCalled());
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByLabelText('Note')).toHaveValue('Unsaved thought');
    });

    it('closes on Escape', () => {
        const { onClose } = renderDialog();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
