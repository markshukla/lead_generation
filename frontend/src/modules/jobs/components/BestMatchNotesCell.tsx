'use client';

import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type Props = {
    candidateId: number | string;
    candidateName?: string;
    preview?: string;
    isLoading?: boolean;
    isNotesExpanded?: boolean;
    onOpenNotes?: () => void;
};

export function BestMatchNotesCell({
    candidateId,
    candidateName,
    preview = '',
    isLoading = false,
    isNotesExpanded = false,
    onOpenNotes,
}: Props) {
    void candidateId;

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
