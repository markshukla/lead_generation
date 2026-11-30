'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, X } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { Button } from '@/components/ui/Button';
import { notesKeys } from '@/modules/notes/queryKeys';
import { useNotes } from '@/modules/notes/hooks/useNotes';
import type { EntityNote } from '@/modules/notes/services/notesService';
import { formatNoteDate, sortNotesNewestFirst } from '@/modules/notes/utils/notesPreviewUtils';

type Props = {
    open: boolean;
    candidateId: number | string | null;
    candidateName?: string;
    onClose: () => void;
    /** Job shortlist context — sent as pipeline_job_id on note create/update. */
    pipelineJobId?: number | string;
    onActivityChanged?: () => void;
};

/** Mounted only while open, so the draft never survives a close. */
export function QuickAddNoteDialog({
    open,
    candidateId,
    candidateName,
    onClose,
    pipelineJobId,
    onActivityChanged,
}: Props) {
    if (!open || candidateId == null || candidateId === '') return null;
    return (
        <QuickAddNoteDialogInner
            candidateId={candidateId}
            candidateName={candidateName}
            onClose={onClose}
            pipelineJobId={pipelineJobId}
            onActivityChanged={onActivityChanged}
        />
    );
}

type InnerProps = {
    candidateId: number | string;
    candidateName?: string;
    onClose: () => void;
    pipelineJobId?: number | string;
    onActivityChanged?: () => void;
};

/** Treat a note as edited only when it changed well after it was written. */
function wasEdited(note: EntityNote): boolean {
    const created = new Date(note.created_at).getTime();
    const updated = new Date(note.updated_at).getTime();
    return Number.isFinite(created) && Number.isFinite(updated) && updated - created > 60_000;
}

function QuickAddNoteDialogInner({
    candidateId,
    candidateName,
    onClose,
    pipelineJobId,
    onActivityChanged,
}: InnerProps) {
    const titleId = useId();
    const textareaId = useId();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [draft, setDraft] = useState('');
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editText, setEditText] = useState('');
    const queryClient = useQueryClient();

    const { notes, isLoading, createNote, updateNote, isCreating, isUpdating } = useNotes(
        { candidate: candidateId },
        { pipelineJobId },
    );
    const history = useMemo(() => sortNotesNewestFirst(notes), [notes]);

    useEffect(() => {
        const timer = window.setTimeout(() => textareaRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
    }, []);

    // Refresh both the per-candidate list and the table's bulk preview.
    const refreshNotes = useCallback(
        () => queryClient.invalidateQueries({ queryKey: notesKeys.lists() }),
        [queryClient],
    );

    const handleSave = useCallback(async () => {
        const note = draft.trim();
        if (!note || isCreating) return;
        try {
            await createNote(note);
            // Stay open so the new entry is visible on top of the history.
            setDraft('');
            await refreshNotes();
            if (pipelineJobId != null && pipelineJobId !== '') {
                onActivityChanged?.();
            }
            textareaRef.current?.focus();
        } catch {
            // useNotes surfaces the failure as a toast; keep the draft so it is not lost.
        }
    }, [createNote, draft, isCreating, onActivityChanged, pipelineJobId, refreshNotes]);

    const startEdit = useCallback((note: EntityNote) => {
        setEditingId(note.id);
        setEditText(note.note);
    }, []);

    const cancelEdit = useCallback(() => {
        setEditingId(null);
        setEditText('');
    }, []);

    const handleSaveEdit = useCallback(async () => {
        const note = editText.trim();
        if (editingId == null || !note || isUpdating) return;
        try {
            await updateNote({ noteId: editingId, note });
            cancelEdit();
            await refreshNotes();
            if (pipelineJobId != null && pipelineJobId !== '') {
                onActivityChanged?.();
            }
        } catch {
            // useNotes surfaces the failure as a toast; keep the edit open.
        }
    }, [cancelEdit, editText, editingId, isUpdating, onActivityChanged, pipelineJobId, refreshNotes, updateNote]);

    // Escape first leaves an inline edit, then closes. It must not reach the window behind.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (editingId != null) cancelEdit();
            else onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [cancelEdit, editingId, onClose]);

    const canSave = draft.trim().length > 0 && !isCreating;
    const editingNote = history.find((note) => note.id === editingId) ?? null;
    const canSaveEdit =
        editText.trim().length > 0 && !isUpdating && editText.trim() !== editingNote?.note.trim();

    return (
        <ModalBackdrop onClose={onClose} className="z-[90]">
            <div
                className="flex max-h-[85vh] w-[92vw] max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-4 py-3">
                    <div className="min-w-0">
                        <h2 id={titleId} className="text-sm font-semibold text-gray-900">
                            Add note
                        </h2>
                        {candidateName ? (
                            <p className="mt-0.5 truncate text-xs text-gray-500">{candidateName}</p>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="shrink-0 rounded-lg p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                        aria-label="Close add note"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="shrink-0 border-b border-gray-100 px-4 py-3">
                    <label className="sr-only" htmlFor={textareaId}>
                        Note
                    </label>
                    <textarea
                        id={textareaId}
                        ref={textareaRef}
                        value={draft}
                        rows={4}
                        spellCheck
                        placeholder="Write a note for this candidate…"
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                event.preventDefault();
                                void handleSave();
                            }
                        }}
                        className="w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-400/40"
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gray-400">Ctrl+Enter to save</span>
                        <Button
                            type="button"
                            size="sm"
                            onClick={() => void handleSave()}
                            disabled={!canSave}
                            className="min-w-[96px] gap-1.5"
                        >
                            {isCreating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                            {isCreating ? 'Saving…' : 'Save note'}
                        </Button>
                    </div>
                </div>

                <section aria-label="Previous notes" className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                    <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                        Previous notes{history.length > 0 ? ` (${history.length})` : ''}
                    </h3>
                    {isLoading ? (
                        <p className="flex items-center gap-1.5 text-xs text-gray-400" aria-busy="true">
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                            Loading notes…
                        </p>
                    ) : history.length === 0 ? (
                        <p className="text-xs text-gray-400">No notes yet.</p>
                    ) : (
                        <ul className="space-y-2">
                            {history.map((note) => {
                                const isEditing = note.id === editingId;
                                return (
                                    <li
                                        key={note.id}
                                        data-testid="previous-note"
                                        className="rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-2"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-[11px] text-gray-500">
                                                <time dateTime={note.created_at}>{formatNoteDate(note.created_at)}</time>
                                                {wasEdited(note) ? (
                                                    <span title={`Edited ${formatNoteDate(note.updated_at)}`}>
                                                        {' · edited'}
                                                    </span>
                                                ) : null}
                                            </p>
                                            {!isEditing ? (
                                                <button
                                                    type="button"
                                                    onClick={() => startEdit(note)}
                                                    disabled={editingId != null}
                                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-purple-600 transition hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                    aria-label={`Edit note from ${formatNoteDate(note.created_at)}`}
                                                >
                                                    <Pencil className="h-3 w-3" aria-hidden />
                                                    Edit
                                                </button>
                                            ) : null}
                                        </div>
                                        {isEditing ? (
                                            <div className="mt-1.5">
                                                <textarea
                                                    value={editText}
                                                    rows={3}
                                                    spellCheck
                                                    autoFocus
                                                    aria-label="Edit note"
                                                    onChange={(event) => setEditText(event.target.value)}
                                                    onKeyDown={(event) => {
                                                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                                            event.preventDefault();
                                                            void handleSaveEdit();
                                                        }
                                                    }}
                                                    className="w-full resize-y rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-[13px] leading-[1.5] text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400/40"
                                                />
                                                <div className="mt-1.5 flex justify-end gap-2">
                                                    <Button type="button" variant="outline" size="sm" onClick={cancelEdit}>
                                                        Cancel
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        onClick={() => void handleSaveEdit()}
                                                        disabled={!canSaveEdit}
                                                        className="gap-1.5"
                                                    >
                                                        {isUpdating ? (
                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                                        ) : null}
                                                        {isUpdating ? 'Saving…' : 'Save changes'}
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-[1.5] text-gray-800">
                                                {note.note}
                                            </p>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>

                <div className="flex shrink-0 items-center justify-end border-t border-gray-100 px-4 py-3">
                    <Button type="button" variant="outline" size="sm" onClick={onClose}>
                        Close
                    </Button>
                </div>
            </div>
        </ModalBackdrop>
    );
}
