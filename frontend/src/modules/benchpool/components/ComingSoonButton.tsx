'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function ComingSoonButton({
    children,
    className,
    icon,
}: {
    children: ReactNode;
    className?: string;
    icon?: ReactNode;
}) {
    return (
        <button
            type="button"
            disabled
            title="Coming Soon"
            aria-label={`${typeof children === 'string' ? children : 'Action'} — Coming Soon`}
            className={cn(
                'inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-400 opacity-70',
                className,
            )}
        >
            {icon}
            {children}
            <span className="rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">
                Soon
            </span>
        </button>
    );
}
