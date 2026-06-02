'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FileEdit, Loader2, SendHorizontal, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { extractValidationFieldErrors, getApiError } from '@/lib/apiUtils';
import { useCandidateNotes } from '@/modules/candidates/hooks/useCandidateNotes';
import type { CandidateNote } from '@/modules/candidates/services/candidateNotesService';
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

export type CandidateNotesPanelProps = {
    candidateId: number | string;
    /** Compact layout for Best Match expanded row */
    compact?: boolean;
    textareaId?: string;
    className?: string;
};

export function CandidateNotesPanel({
    candidateId,
    compact = false,
    textareaId = 'candidate-notes-editor',
    className,
}: CandidateNotesPanelProps) {
    const {
        notes,
        isLoading,
        isSaving,
        isDeleting,
        createNote,
        updateNote,
        deleteNote,
    } = useCandidateNotes(candidateId);

    const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
    const [notesMode, setNotesMode] = useState<'view' | 'create' | 'edit'>('view');
    const [notesText, setNotesText] = useState('');
    const [notesError, setNotesError] = useState<string | null>(null);
    const [notesSaveSuccess, setNotesSaveSuccess] = useState(false);
    const notesSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const notesTextareaRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        setNotesMode('view');
        setNotesText('');
        setSelectedNoteId(null);
        setNotesError(null);
        setNotesSaveSuccess(false);
    }, [candidateId]);

    useEffect(() => {
        if (notesMode !== 'view' || notes.length === 0) return;
        if (selectedNoteId == null || !notes.some((n) => n.id === selectedNoteId)) {
            const first = notes[0];
            setSelectedNoteId(first?.id ?? null);
            setNotesText(first?.note ?? '');
        }
    }, [notes, notesMode, selectedNoteId]);

    useEffect(() => {
        if (notesMode !== 'view') return;
        const selected = notes.find((note) => note.id === selectedNoteId) ?? null;
        setNotesText(selected?.note ?? '');
    }, [notes, notesMode, selectedNoteId]);

    useEffect(() => {
        return () => {
            if (notesSuccessTimerRef.current) clearTimeout(notesSuccessTimerRef.current);
        };
    }, []);

    const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;
    const baselineNoteText = notesMode === 'edit' ? selectedNote?.note ?? '' : '';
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
            } else if (notesMode === 'edit' && selectedNote) {
                const updated = await updateNote({ noteId: selectedNote.id, note: trimmed });
                setSelectedNoteId(updated.id);
                setNotesText(updated.note);
            }
            markSaved();
        } catch (err: unknown) {
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const fields = extractValidationFieldErrors(data);
            setNotesError(fields.note || fields.notes || fields.general || getApiError(err));
        }
    }, [createNote, markSaved, notesMode, notesText, selectedNote, updateNote]);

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

    const selectNote = (note: CandidateNote) => {
        setSelectedNoteId(note.id);
        setNotesMode('view');
        setNotesText(note.note);
        setNotesError(null);
        setNotesSaveSuccess(false);
    };

    return (
        <div className={cn('min-h-0', className)}>
            <div className={cn('overflow-hidden rounded-xl bg-slate-50/50', compact ? 'p-0' : '')}>
                <div
                    className={cn(
                        'flex flex-wrap items-center justify-end gap-2 pb-3 pt-0.5',
                        compact ? 'px-0' : 'px-1 sm:px-0',
                    )}
                >
                    {notesSaveSuccess ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200/80">
                            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                            Saved
                        </span>
                    ) : notesUnsaved ? (
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200/90">
                            Unsaved changes
                        </span>
                    ) : (
                        <span className="text-[11px] font-medium text-gray-400">All changes saved</span>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            setNotesMode('create');
                            setSelectedNoteId(null);
                            setNotesText('');
                            setNotesError(null);
                            setNotesSaveSuccess(false);
                            requestAnimationFrame(() => notesTextareaRef.current?.focus());
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-3 py-2 text-[12px] font-semibold text-[#7C3AED] shadow-sm transition hover:bg-purple-50"
                    >
                        + New
                    </button>
                    <button
                        type="button"
                        disabled={isSaving || notesMode === 'view' || !notesText.trim()}
                        onClick={() => void saveNotes()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3 py-2 text-[12px] font-semibold text-white shadow-sm shadow-purple-200/80 transition hover:bg-purple-700 disabled:pointer-events-none disabled:opacity-50"
                    >
                        {isSaving ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        ) : (
                            <SendHorizontal className="h-3.5 w-3.5 shrink-0" />
                        )}
                        Save
                    </button>
                    {selectedNote && notesMode === 'view' ? (
                        <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDelete()}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-2 text-[12px] font-semibold text-red-600 shadow-sm transition hover:bg-red-50 disabled:opacity-50"
                            title="Delete note"
                        >
                            {isDeleting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                            )}
                            Delete
                        </button>
                    ) : null}
                </div>

                {notesMode !== 'view' ? (
                    <div className="px-0 pb-1 pt-0">
                        <label htmlFor={textareaId} className="sr-only">
                            Recruiter notes
                        </label>
                        <div className="rounded-xl bg-white p-0 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]">
                            <textarea
                                ref={notesTextareaRef}
                                id={textareaId}
                                value={notesText}
                                onChange={(e) => {
                                    setNotesText(e.target.value);
                                    setNotesError(null);
                                    setNotesSaveSuccess(false);
                                }}
                                placeholder="Interview feedback, salary discussion, follow-up tasks, internal comments…"
                                rows={compact ? 6 : 9}
                                maxLength={C.notesMaxLength}
                                spellCheck
                                className={cn(
                                    'w-full resize-y rounded-[10px] border-0 bg-transparent px-3.5 py-3 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500/30',
                                    compact ? 'min-h-[140px]' : 'min-h-[200px]',
                                )}
                            />
                        </div>

                        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <span className="text-[11px] text-gray-500">
                                {notesText.length.toLocaleString()} / {C.notesMaxLength.toLocaleString()} characters
                            </span>
                            <span className="text-[11px] text-gray-400">
                                {notesUnsaved ? 'Unsaved changes' : 'Ready to save'}
                            </span>
                        </div>

                        {notesError ? (
                            <p
                                className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700"
                                role="alert"
                            >
                                {notesError}
                            </p>
                        ) : null}
                    </div>
                ) : (
                    <div className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-3 text-[12px] text-gray-500">
                        Click <span className="font-semibold text-[#7C3AED]">+ New</span> to write a note, or select a
                        note below and use <span className="font-semibold text-gray-700">Edit</span> on the right.
                    </div>
                )}
            </div>

            <div className={cn('mt-5', compact && 'mt-4')}>
                <div className="mb-2 flex items-center justify-between">
                    <h5 className="text-[12px] font-semibold tracking-wide text-gray-500">Notes History</h5>
                    {isLoading ? <span className="text-[11px] text-gray-400">Loading...</span> : null}
                </div>
                <div className="grid gap-2.5">
                    {notes.length === 0 && !isLoading ? (
                        <div className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-3 text-[12px] text-gray-500">
                            No saved notes yet. Click <span className="font-semibold text-[#7C3AED]">+ New</span> to
                            create the first note.
                        </div>
                    ) : (
                        notes.map((note) => {
                            const isSelected = selectedNoteId === note.id && notesMode !== 'create';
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
                                        'cursor-pointer rounded-xl border px-4 py-3 text-left transition',
                                        isSelected
                                            ? 'border-purple-300 bg-purple-50/70'
                                            : 'border-gray-100 bg-white hover:bg-gray-50',
                                    )}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <p className="min-w-0 flex-1 line-clamp-2 text-[13px] font-medium leading-6 text-gray-800">
                                            {note.note}
                                        </p>
                                        <div className="flex shrink-0 items-center gap-2">
                                            <span className="shrink-0 text-[11px] text-gray-400">
                                                {formatNoteTimestamp(note.updated_at || note.created_at)}
                                            </span>
                                            {isSelected ? (
                                                <button
                                                    type="button"
                                                    disabled={isSaving}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setNotesMode('edit');
                                                        setNotesText(note.note);
                                                        setNotesError(null);
                                                        setNotesSaveSuccess(false);
                                                        requestAnimationFrame(() => notesTextareaRef.current?.focus());
                                                    }}
                                                    className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-40"
                                                >
                                                    <FileEdit className="h-3 w-3 shrink-0" />
                                                    Edit
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}
