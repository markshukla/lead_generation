'use client';

import { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCandidateNotes } from '@/modules/candidates/hooks/useCandidateNotes';
import type { CandidateNote } from '@/modules/candidates/services/candidateNotesService';

function latestNote(notes: CandidateNote[]): CandidateNote | null {
    if (notes.length === 0) return null;
    return [...notes].sort((a, b) => {
        const ta = new Date(a.updated_at || a.created_at).getTime();
        const tb = new Date(b.updated_at || b.created_at).getTime();
        return tb - ta;
    })[0];
}

type Props = {
    candidateId: number | string;
    candidateName?: string;
    isNotesExpanded?: boolean;
    onOpenNotes?: () => void;
};

export function BestMatchNotesCell({
    candidateId,
    candidateName,
    isNotesExpanded = false,
    onOpenNotes,
}: Props) {
    const { notes, isLoading } = useCandidateNotes(candidateId);
    const preview = useMemo(() => latestNote(notes)?.note?.trim() ?? '', [notes]);

    if (isLoading) {
        return (
            <span className="inline-flex items-center gap-1 text-[12px] text-slate-400" aria-busy="true">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                <span className="sr-only">Loading notes</span>
            </span>
        );
    }

    if (!preview) {
        return <span className="text-[12px] text-slate-400">—</span>;
    }

    return (
        <button
            type="button"
            title={preview}
            aria-label={`View notes for ${candidateName || 'candidate'}`}
            aria-expanded={isNotesExpanded}
            onClick={(e) => {
                e.stopPropagation();
                onOpenNotes?.();
            }}
            onDoubleClick={(e) => {
                e.stopPropagation();
                onOpenNotes?.();
            }}
            className={cn(
                'group/notes w-full max-w-full rounded-md px-1 py-0.5 text-left transition-colors',
                'hover:bg-slate-100/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400',
                isNotesExpanded && 'bg-purple-50/80 ring-1 ring-purple-200',
            )}
        >
            <span className="line-clamp-2 text-[12px] font-normal leading-snug text-slate-700 group-hover/notes:text-slate-900">
                {preview}
            </span>
        </button>
    );
}
