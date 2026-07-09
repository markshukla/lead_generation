'use client';

import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type Props = {
    jobId: number | string;
    jobTitle?: string;
    preview?: string;
    isLoading?: boolean;
    onOpenNotes?: () => void;
};

export function JobNotesCell({ jobId, jobTitle, preview = '', isLoading = false, onOpenNotes }: Props) {
    void jobId;

    if (isLoading) {
        return (
            <span className="inline-flex items-center gap-1 text-[12px] text-slate-400" aria-busy="true">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                <span className="sr-only">Loading notes</span>
            </span>
        );
    }

    return (
        <button
            type="button"
            title={preview || 'Add job notes'}
            aria-label={`View notes for ${jobTitle || 'job'}`}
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
            )}
        >
            <span
                className={cn(
                    'line-clamp-2 text-[12px] font-normal leading-snug',
                    preview ? 'text-slate-700 group-hover/notes:text-slate-900' : 'text-slate-400',
                )}
            >
                {preview || '—'}
            </span>
        </button>
    );
}
