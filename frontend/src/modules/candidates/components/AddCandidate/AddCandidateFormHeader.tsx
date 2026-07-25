'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

type AddCandidateFormHeaderProps = {
    title: string;
    subtitle: string;
    onClose: () => void;
    closeDisabled?: boolean;
    headerExtra?: ReactNode;
    resumeSlot: ReactNode;
    className?: string;
};

export function AddCandidateFormHeader({
    title,
    subtitle,
    onClose,
    closeDisabled = false,
    headerExtra,
    resumeSlot,
    className,
}: AddCandidateFormHeaderProps) {
    return (
        <div
            className={cn(
                'relative shrink-0 border-b border-gray-100 px-6 pb-5 pt-5 sm:pt-6',
                className,
            )}
        >
            <button
                type="button"
                onClick={onClose}
                disabled={closeDisabled}
                className="absolute right-4 top-4 rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:pointer-events-none disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2"
                aria-label="Close"
            >
                <X className="h-5 w-5" aria-hidden />
            </button>
            <div className="flex flex-col gap-4 pr-10 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:pr-12">
                <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-bold tracking-tight text-gray-900">{title}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-gray-500">{subtitle}</p>
                    {headerExtra}
                </div>
                {resumeSlot}
            </div>
        </div>
    );
}
