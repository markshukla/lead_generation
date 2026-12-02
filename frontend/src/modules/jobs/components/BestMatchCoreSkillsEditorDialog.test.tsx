import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BestMatchCoreSkillsEditorDialog } from '@/modules/jobs/components/BestMatchCoreSkillsEditorDialog';
import type { Candidate } from '@/modules/candidates/services/candidateService';

const saveSkills = vi.fn();

function makeCandidate(skills: string[]): Candidate {
    return {
        id: 42,
        skills,
    } as Candidate;
}

type RenderOptions = {
    open?: boolean;
    initialSkills?: string[] | null;
    isSaving?: boolean;
};

function renderDialog({
    open = true,
    initialSkills = ['Python'],
    isSaving = false,
}: RenderOptions = {}) {
    const onClose = vi.fn();
    render(
        <BestMatchCoreSkillsEditorDialog
            open={open}
            candidateName="Jordan Lee"
            initialSkills={initialSkills}
            isSaving={isSaving}
            onClose={onClose}
            saveSkills={saveSkills}
        />,
    );
    return { onClose };
}

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('BestMatchCoreSkillsEditorDialog', () => {
    it('renders nothing when closed', () => {
        renderDialog({ open: false });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('shows initial skills as chips and disables Save when unchanged', () => {
        renderDialog({ initialSkills: ['Python', 'React'] });
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByText('Jordan Lee')).toBeInTheDocument();
        expect(screen.getByText('Python')).toBeInTheDocument();
        expect(screen.getByText('React')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('rejects case-insensitive duplicate skills on add', () => {
        renderDialog({ initialSkills: ['Python'] });
        const input = screen.getByLabelText('Add skill');
        fireEvent.change(input, { target: { value: 'python' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        const chips = screen.getAllByTestId('skill-chips')[0]?.querySelectorAll('span.inline-flex') ?? [];
        expect(chips.length).toBe(1);
    });

    it('calls saveSkills once with normalized list and closes on success', async () => {
        saveSkills.mockResolvedValueOnce(makeCandidate(['Python', 'Django']));
        const { onClose } = renderDialog({ initialSkills: ['Python'] });
        const input = screen.getByLabelText('Add skill');
        fireEvent.change(input, { target: { value: '  Django  ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(saveSkills).toHaveBeenCalledTimes(1));
        expect(saveSkills).toHaveBeenCalledWith(['Python', 'Django']);
        await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it('keeps draft and shows error when save fails', async () => {
        saveSkills.mockRejectedValueOnce(new Error('Network error'));
        renderDialog({ initialSkills: [] });
        const input = screen.getByLabelText('Add skill');
        fireEvent.change(input, { target: { value: 'Go' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        expect(screen.getByText('Go')).toBeInTheDocument();
        expect(saveSkills).toHaveBeenCalledTimes(1);
    });

    it('Cancel closes without saving', () => {
        const { onClose } = renderDialog({ initialSkills: ['Python'] });
        const input = screen.getByLabelText('Add skill');
        fireEvent.change(input, { target: { value: 'Rust' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(saveSkills).not.toHaveBeenCalled();
        expect(onClose).toHaveBeenCalled();
    });

    it('does not call save while isSaving', () => {
        renderDialog({ initialSkills: ['Python'], isSaving: true });
        expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    });
});