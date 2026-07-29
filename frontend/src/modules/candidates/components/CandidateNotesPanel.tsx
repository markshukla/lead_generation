'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { FileEdit, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { extractValidationFieldErrors, getApiError } from '@/lib/apiUtils';
import { FormActionFooter } from '@/components/ui/FormActionFooter';
import type { SaveStatus } from '@/components/ui/SaveStatusIndicator';
import { useNotes } from '@/modules/notes/hooks/useNotes';
import type { EntityNote } from '@/modules/notes/services/notesService';
import { C } from '@/modules/candidates/validation/candidateValidation';

function formatNoteTimestamp(value?: string) {
    if (!value) return '';
    try {
        return new Date(value).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
        });
    } catch {
        return value;
    }
}

const EMBEDDED_SECONDARY_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';

const EMBEDDED_DELETE_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-600 shadow-sm transition hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';

const EMBEDDED_SAVE_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#6D28D9] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';

export type NotesPanelFooterState = {
    status: SaveStatus;
    canSave: boolean;
    canEdit: boolean;
    canDelete: boolean;
    isDeleting: boolean;
    save: () => void;
    startNew: () => void;
    startEdit: () => void;
    deleteSelected: () => void;
};

export type CandidateNotesPanelProps = {
    candidateId?: number | string;
    jobDescriptionId?: number | string;
    /** Compact layout for Best Match expanded row */
    compact?: boolean;
    textareaId?: string;
    className?: string;
    /**
     * `inline` — action bar at top of panel (contact panel, standalone).
     * `footer` — parent renders sticky footer via `onFooterStateChange`.
     * `embedded` — actions live inside the panel below the editor (Best Match modal).
     */
    actionsPlacement?: 'inline' | 'footer' | 'embedded';
    onFooterStateChange?: (state: NotesPanelFooterState | null) => void;
};

export function CandidateNotesPanel(props: CandidateNotesPanelProps) {
    const panelKey = `${props.candidateId ?? ''}:${props.jobDescriptionId ?? ''}`;
    return <CandidateNotesPanelInner key={panelKey} {...props} />;
}

function CandidateNotesPanelInner({
    candidateId,
    jobDescriptionId,
    compact = false,
    textareaId = 'candidate-notes-editor',
    className,
    actionsPlacement = 'inline',
    onFooterStateChange,
}: CandidateNotesPanelProps) {
    const notesTarget =
        jobDescriptionId != null && jobDescriptionId !== ''
            ? { job_description: jobDescriptionId }
            : candidateId != null && candidateId !== ''
              ? { candidate: candidateId }
              : null;

    const {
        notes,
        isLoading,
        isSaving,
        isDeleting,
        createNote,
        updateNote,
        deleteNote,
    } = useNotes(notesTarget);

    const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
    const [notesMode, setNotesMode] = useState<'view' | 'create' | 'edit'>('view');
    const [notesText, setNotesText] = useState('');
    const [notesError, setNotesError] = useState<string | null>(null);
    const [notesSaveSuccess, setNotesSaveSuccess] = useState(false);
    const notesSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const notesTextareaRef = useRef<HTMLTextAreaElement>(null);

    const isEmbedded = actionsPlacement === 'embedded';

    const resolvedSelectedNoteId =
        notesMode === 'view'
            ? selectedNoteId != null && notes.some((note) => note.id === selectedNoteId)
                ? selectedNoteId
                : notes[0]?.id ?? null
            : selectedNoteId;

    useEffect(() => {
        return () => {
            if (notesSuccessTimerRef.current) clearTimeout(notesSuccessTimerRef.current);
        };
    }, []);

    const selectedNote = notes.find((note) => note.id === resolvedSelectedNoteId) ?? null;
    const baselineNoteText = notesMode === 'edit' ? selectedNote?.note ?? '' : '';
    const displayedNotesText = notesMode === 'view' ? (selectedNote?.note ?? '') : notesText;
    const notesUnsaved = notesMode !== 'view' && notesText !== baselineNoteText;

    const markSaved = useCallback(() => {
        setNotesMode('view');
        setNotesSaveSuccess(true);
        if (notesSuccessTimerRef.current) clearTimeout(notesSuccessTimerRef.current);
        notesSuccessTimerRef.current = setTimeout(() => {
            setNotesSaveSuccess(false);
            notesSuccessTimerRef.current = null;
        }, 4000);
    }, []);

    const saveNotes = useCallback(async () => {
        const trimmed = notesText.trim();
        if (!trimmed) {
            setNotesError('Note cannot be blank.');
            return;
        }
        if (trimmed.length > C.notesMaxLength) {
            setNotesError(`Notes must be ${C.notesMaxLength.toLocaleString()} characters or fewer.`);
            return;
        }
        setNotesError(null);
        try {
            if (notesMode === 'create') {
                const created = await createNote(trimmed);
                setSelectedNoteId(created.id);
                setNotesText(created.note);
                markSaved();
            } else if (notesMode === 'edit') {
                if (!selectedNote) {
                    setNotesError('Could not determine which note to update. Select a note and try again.');
                    return;
                }
                const updated = await updateNote({ noteId: selectedNote.id, note: trimmed });
                setSelectedNoteId(updated.id);
                setNotesText(updated.note);
                markSaved();
            }
        } catch (err: unknown) {
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const fields = extractValidationFieldErrors(data);
            setNotesError(fields.note || fields.notes || fields.general || getApiError(err));
        }
    }, [createNote, markSaved, notesMode, notesText, selectedNote, updateNote]);

    const startNewNote = useCallback(() => {
        setNotesMode('create');
        setSelectedNoteId(null);
        setNotesText('');
        setNotesError(null);
        setNotesSaveSuccess(false);
        requestAnimationFrame(() => notesTextareaRef.current?.focus());
    }, []);

    const startEditSelectedNote = useCallback(() => {
        if (!selectedNote || notesMode !== 'view') return;
        setSelectedNoteId(selectedNote.id);
        setNotesMode('edit');
        setNotesText(selectedNote.note);
        setNotesError(null);
        setNotesSaveSuccess(false);
        requestAnimationFrame(() => notesTextareaRef.current?.focus());
    }, [notesMode, selectedNote]);

    const handleDelete = useCallback(async () => {
        if (!selectedNote || notesMode !== 'view') return;
        if (!window.confirm('Delete this note? This cannot be undone.')) return;
        setNotesError(null);
        try {
            await deleteNote(selectedNote.id);
            setSelectedNoteId(null);
            setNotesText('');
        } catch (err: unknown) {
            setNotesError(getApiError(err) || 'Failed to delete note.');
        }
    }, [deleteNote, notesMode, selectedNote]);

    const saveStatus: SaveStatus = isSaving ? 'saving' : notesUnsaved ? 'unsaved' : 'saved';
    const canSave = notesMode !== 'view' && notesUnsaved && Boolean(notesText.trim());
    const canEdit = Boolean(selectedNote && notesMode === 'view');
    const canDelete = Boolean(selectedNote && notesMode === 'view');

    useEffect(() => {
        if (actionsPlacement !== 'footer' && actionsPlacement !== 'embedded') {
            onFooterStateChange?.(null);
            return;
        }
        onFooterStateChange?.({
            status: saveStatus,
            canSave,
            canEdit,
            canDelete,
            isDeleting,
            save: () => void saveNotes(),
            startNew: startNewNote,
            startEdit: startEditSelectedNote,
            deleteSelected: () => void handleDelete(),
        });
    }, [
        actionsPlacement,
        canDelete,
        canEdit,
        canSave,
        handleDelete,
        isDeleting,
        onFooterStateChange,
        saveNotes,
        saveStatus,
        startEditSelectedNote,
        startNewNote,
    ]);

    const selectNote = (note: EntityNote) => {
        setSelectedNoteId(note.id);
        setNotesMode('view');
        setNotesText(note.note);
        setNotesError(null);
        setNotesSaveSuccess(false);
    };

    const renderSecondaryActions = () => (
        <>
            <button
                type="button"
                onClick={startNewNote}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-[#7C3AED] shadow-sm transition hover:border-purple-200 hover:bg-purple-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2"
            >
                <Plus className="h-4 w-4 shrink-0" aria-hidden />
                New note
            </button>
            <button
                type="button"
                disabled={!canEdit || isSaving}
                onClick={startEditSelectedNote}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45"
                aria-label="Edit selected note"
            >
                <FileEdit className="h-4 w-4 shrink-0" aria-hidden />
                Edit
            </button>
            {canDelete ? (
                <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleDelete()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-600 shadow-sm transition hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 disabled:opacity-50"
                    aria-label="Delete selected note"
                >
                    {isDeleting ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                        <Trash2 className="h-4 w-4" aria-hidden />
                    )}
                    Delete
                </button>
            ) : null}
        </>
    );

    const renderEmbeddedActions = () => (
        <div className="flex flex-wrap items-center justify-end gap-2">
            <button
                type="button"
                disabled={!canEdit || isSaving}
                onClick={startEditSelectedNote}
                className={EMBEDDED_SECONDARY_BTN}
                aria-label="Edit selected note"
            >
                <FileEdit className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Edit
            </button>
            <button
                type="button"
                disabled={!canDelete || isDeleting || isSaving}
                onClick={() => void handleDelete()}
                className={EMBEDDED_DELETE_BTN}
                aria-label="Delete selected note"
            >
                {isDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                    <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
                Delete
            </button>
            <button
                type="button"
                disabled={!canSave || isSaving}
                onClick={() => void saveNotes()}
                className={EMBEDDED_SAVE_BTN}
                aria-label="Save note"
                aria-busy={isSaving || undefined}
            >
                {isSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                    <Save className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
                Save note
            </button>
        </div>
    );

    const renderEmbeddedComposer = () => {
        const isComposing = notesMode === 'create' || notesMode === 'edit';

        if (isComposing) {
            return (
                <div className="space-y-3 rounded-xl border border-purple-200 bg-white shadow-sm">
                    <label htmlFor={textareaId} className="sr-only">
                        Recruiter notes
                    </label>
                    <textarea
                        ref={notesTextareaRef}
                        id={textareaId}
                        value={displayedNotesText}
                        onChange={(e) => {
                            setNotesText(e.target.value);
                            setNotesError(null);
                            setNotesSaveSuccess(false);
                        }}
                        placeholder="Interview feedback, salary discussion, follow-up tasks, internal comments…"
                        rows={8}
                        maxLength={C.notesMaxLength}
                        spellCheck
                        className="w-full resize-y rounded-xl border-0 bg-transparent px-3.5 py-3 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500/30 min-h-[180px]"
                    />
                    <div className="px-3.5">{renderEmbeddedActions()}</div>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-3">
                        <span className="text-[11px] text-gray-500">
                            {notesText.length.toLocaleString()} / {C.notesMaxLength.toLocaleString()} characters
                        </span>
                        <span className="text-[11px] text-gray-400">
                            {notesUnsaved ? 'Unsaved changes' : 'Ready to save'}
                        </span>
                    </div>
                    {notesError ? (
                        <p
                            className="mx-3.5 mb-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700"
                            role="alert"
                        >
                            {notesError}
                        </p>
                    ) : null}
                </div>
            );
        }

        if (isLoading) return null;

        if (notes.length === 0) {
            return (
                <button
                    type="button"
                    onClick={startNewNote}
                    className="w-full rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-3 text-left text-[12px] text-gray-500 transition hover:border-purple-200 hover:bg-purple-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                >
                    No saved notes yet.{' '}
                    <span className="font-semibold text-[#7C3AED]">Click here to create the first note.</span>
                </button>
            );
        }

        return (
            <button
                type="button"
                onClick={startNewNote}
                className="w-full rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-2.5 text-left text-[12px] text-gray-500 transition hover:border-purple-200 hover:bg-purple-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
            >
                <span className="font-semibold text-[#7C3AED]">Add another note</span>
            </button>
        );
    };

    const renderNotesEditor = (embedded = false) => (
        <div className={embedded ? 'space-y-3' : 'px-0 pb-1 pt-0'}>
            <label htmlFor={textareaId} className="sr-only">
                Recruiter notes
            </label>
            <div
                className={cn(
                    'rounded-xl bg-white shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]',
                    embedded && 'border border-gray-100',
                )}
            >
                <textarea
                    ref={notesTextareaRef}
                    id={textareaId}
                    value={displayedNotesText}
                    onChange={(e) => {
                        setNotesText(e.target.value);
                        setNotesError(null);
                        setNotesSaveSuccess(false);
                    }}
                    placeholder="Interview feedback, salary discussion, follow-up tasks, internal comments…"
                    rows={embedded ? 8 : compact ? 6 : 9}
                    maxLength={C.notesMaxLength}
                    spellCheck
                    className={cn(
                        'w-full resize-y rounded-[10px] border-0 bg-transparent px-3.5 py-3 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500/30',
                        embedded ? 'min-h-[180px]' : compact ? 'min-h-[140px]' : 'min-h-[200px]',
                    )}
                />
            </div>

            {embedded ? (
                <>
                    {renderEmbeddedActions()}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-500">
                            {notesText.length.toLocaleString()} / {C.notesMaxLength.toLocaleString()} characters
                        </span>
                        <span className="text-[11px] text-gray-400">
                            {notesUnsaved ? 'Unsaved changes' : 'Ready to save'}
                        </span>
                    </div>
                </>
            ) : (
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-[11px] text-gray-500">
                        {notesText.length.toLocaleString()} / {C.notesMaxLength.toLocaleString()} characters
                    </span>
                    {actionsPlacement === 'footer' ? (
                        <span className="text-[11px] text-gray-400">
                            {notesUnsaved ? 'Press Save in the footer to commit' : 'No pending edits'}
                        </span>
                    ) : (
                        <span className="text-[11px] text-gray-400">
                            {notesUnsaved ? 'Unsaved changes' : 'Ready to save'}
                        </span>
                    )}
                </div>
            )}

            {notesError ? (
                <p
                    className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700"
                    role="alert"
                >
                    {notesError}
                </p>
            ) : null}
        </div>
    );

    const renderNotesHistory = (embedded = false) => (
        <div className={embedded ? undefined : cn('mt-5', compact && 'mt-4')}>
            <div className="mb-2.5 flex items-center justify-between gap-2">
                <h5 className="text-[12px] font-semibold uppercase tracking-wide text-gray-500">Notes History</h5>
                {!embedded && isLoading ? <span className="text-[11px] text-gray-400">Loading…</span> : null}
            </div>
            <div className="grid gap-2">
                {!embedded && notes.length === 0 && !isLoading ? (
                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-3 text-[12px] text-gray-500">
                        No saved notes yet. Click{' '}
                        <span className="font-semibold text-[#7C3AED]">New note</span> to create the first note.
                    </div>
                ) : (
                    notes.map((note) => {
                        const isSelected = selectedNoteId === note.id && notesMode !== 'create';
                        const isEditingThisNote = notesMode === 'edit' && selectedNoteId === note.id;
                        if (embedded && isEditingThisNote) return null;
                        return (
                            <div
                                key={note.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => selectNote(note)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        selectNote(note);
                                    }
                                }}
                                className={cn(
                                    'cursor-pointer rounded-lg border px-3.5 py-2.5 text-left transition',
                                    isSelected
                                        ? 'border-purple-300 bg-purple-50/70'
                                        : 'border-gray-100 bg-white hover:border-gray-200 hover:bg-gray-50/80',
                                )}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <p className="min-w-0 flex-1 line-clamp-2 text-[13px] font-medium leading-6 text-gray-800">
                                        {note.note}
                                    </p>
                                    <span className="shrink-0 text-[11px] text-gray-400">
                                        {formatNoteTimestamp(note.updated_at || note.created_at)}
                                    </span>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );

    if (isEmbedded) {
        return (
            <div className={cn('flex min-h-0 flex-col gap-3', className)}>
                <div>
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                        <h5 className="text-[12px] font-semibold uppercase tracking-wide text-gray-500">
                            Notes History
                        </h5>
                        {isLoading ? <span className="text-[11px] text-gray-400">Loading…</span> : null}
                    </div>
                    {notes.length > 0 ? (
                        <div className="mb-3 grid gap-2">
                            {notes.map((note) => {
                                const isSelected = selectedNoteId === note.id && notesMode !== 'create';
                                const isEditingThisNote = notesMode === 'edit' && selectedNoteId === note.id;
                                if (isEditingThisNote) return null;
                                return (
                                    <div
                                        key={note.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => selectNote(note)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                selectNote(note);
                                            }
                                        }}
                                        className={cn(
                                            'cursor-pointer rounded-lg border px-3.5 py-2.5 text-left transition',
                                            isSelected
                                                ? 'border-purple-300 bg-purple-50/70'
                                                : 'border-gray-100 bg-white hover:border-gray-200 hover:bg-gray-50/80',
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <p className="min-w-0 flex-1 line-clamp-2 text-[13px] font-medium leading-6 text-gray-800">
                                                {note.note}
                                            </p>
                                            <span className="shrink-0 text-[11px] text-gray-400">
                                                {formatNoteTimestamp(note.updated_at || note.created_at)}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : null}
                    {renderEmbeddedComposer()}
                </div>
                {notesMode === 'view' ? renderEmbeddedActions() : null}
                {notesMode === 'view' && notesError ? (
                    <p
                        className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700"
                        role="alert"
                    >
                        {notesError}
                    </p>
                ) : null}
            </div>
        );
    }

    return (
        <div className={cn('min-h-0', className)}>
            <div className={cn('overflow-hidden rounded-xl bg-slate-50/50', compact ? 'p-0' : '')}>
                {actionsPlacement === 'inline' ? (
                    <FormActionFooter
                        sticky={false}
                        saveStatus={saveStatus}
                        secondaryActions={renderSecondaryActions()}
                        primaryAction={{
                            label: 'Save',
                            onClick: () => void saveNotes(),
                            disabled: !canSave,
                            loading: isSaving,
                            ariaLabel: 'Save note',
                        }}
                        className="border-0 border-b border-gray-100 bg-transparent px-0 py-0 pb-3 pt-0.5 backdrop-blur-none"
                    />
                ) : null}

                {notesMode !== 'view' ? renderNotesEditor(false) : null}
            </div>

            {renderNotesHistory(false)}
        </div>
    );
}
