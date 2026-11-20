'use client';

import { useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InstantHoverTooltip } from '@/components/ui/InstantHoverTooltip';
import type { EntityNote } from '@/modules/notes/services/notesService';
import { formatNoteDate } from '@/modules/notes/utils/notesPreviewUtils';

type Props = {
    candidateId: number | string;
    candidateName?: string;
    preview?: string;
    isLoading?: boolean;
    isNotesExpanded?: boolean;
    /** All notes for the candidate, newest first; shown together on hover. */
    notes?: EntityNote[];
    /** Double-click opens the small add-note popup. Single click does nothing. */
    onQuickAddNote?: () => void;
};

export function BestMatchNotesCell({
    candidateId,
    candidateName,
    preview = '',
    isLoading = false,
    isNotesExpanded = false,
    notes = [],
    onQuickAddNote,
}: Props) {
    void candidateId;

    // Swallow the click so it does not reach the row behind the cell.
    const handleClick = useCallback((event: React.MouseEvent) => {
        event.stopPropagation();
    }, []);

    const handleDoubleClick = useCallback(
        (event: React.MouseEvent) => {
            event.stopPropagation();
            onQuickAddNote?.();
        },
        [onQuickAddNote],
    );

    if (isLoading) {
        return (
            <span className="inline-flex items-center gap-1 text-[12px] text-slate-400" aria-busy="true">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                <span className="sr-only">Loading notes</span>
            </span>
        );
    }

    const hasHistory = notes.length > 0;

    const button = (
        <button
            type="button"
            title={hasHistory ? undefined : preview || 'Double-click to add a note'}
            aria-label={`Add a note for ${candidateName || 'candidate'}`}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
            className={cn(
                'group/notes w-full max-w-full rounded-md px-1 py-0.5 text-left transition-colors',
                'hover:bg-slate-100/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400',
                isNotesExpanded && 'bg-purple-50/80 ring-1 ring-purple-200',
            )}
        >
            {preview ? (
                <span className="line-clamp-2 text-[12px] font-normal leading-snug text-slate-700 group-hover/notes:text-slate-900">
                    {preview}
                </span>
            ) : (
                <span className="block text-center text-[12px] text-slate-400 group-hover/notes:text-slate-600">
                    —
                </span>
            )}
        </button>
    );

    if (!hasHistory) return button;

    return (
        <InstantHoverTooltip content={<NotesHistoryTooltip notes={notes} />} className="block w-full">
            {button}
        </InstantHoverTooltip>
    );
}

function NotesHistoryTooltip({ notes }: { notes: EntityNote[] }) {
    return (
        <div className="space-y-2" data-testid="notes-history-tooltip">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                {notes.length === 1 ? '1 note' : `${notes.length} notes`}
            </p>
            {notes.map((note, index) => (
                <div key={note.id} className={cn(index > 0 && 'border-t border-gray-100 pt-2')}>
                    <time dateTime={note.created_at} className="block text-[11px] text-gray-500">
                        {formatNoteDate(note.created_at)}
                    </time>
                    <p className="whitespace-pre-wrap text-[12px] text-gray-800">{note.note.trim()}</p>
                </div>
            ))}
            <p className="border-t border-gray-100 pt-1.5 text-[10px] text-gray-400">Double-click to add or edit</p>
        </div>
    );
}
