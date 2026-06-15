'use client';

import type { ReactNode } from 'react';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SaveStatus = 'saved' | 'unsaved' | 'saving';

const STATUS_CONFIG: Record<
    SaveStatus,
    { label: string; className: string; icon: ReactNode }
> = {
    saved: {
        label: 'All changes saved',
        className: 'bg-emerald-50 text-emerald-800 ring-emerald-200/80',
        icon: <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} aria-hidden />,
    },
    unsaved: {
        label: 'Unsaved changes',
        className: 'bg-amber-50 text-amber-900 ring-amber-200/90',
        icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />,
    },
    saving: {
        label: 'Saving…',
        className: 'bg-slate-100 text-slate-700 ring-slate-200/90',
        icon: <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />,
    },
};

export type SaveStatusIndicatorProps = {
    status: SaveStatus;
    className?: string;
    /** Override the default label (e.g. "Screening saved") */
    label?: string;
};

export function SaveStatusIndicator({ status, className, label }: SaveStatusIndicatorProps) {
    const config = STATUS_CONFIG[status];
    const displayLabel = label ?? config.label;

    return (
        <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1',
                config.className,
                className,
            )}
        >
            {config.icon}
            {displayLabel}
        </span>
    );
}
