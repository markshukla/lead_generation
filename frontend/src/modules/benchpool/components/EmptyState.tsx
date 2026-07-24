'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function EmptyState({
    icon: Icon,
    title,
    description,
    action,
    className,
}: {
    icon: LucideIcon;
    title: string;
    description: string;
    action?: React.ReactNode;
    className?: string;
}) {
    return (
        <div
            className={cn(
                'flex flex-col items-center justify-center px-6 py-16 text-center',
                className,
            )}
            role="status"
        >
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-50 text-purple-600">
                <Icon className="h-7 w-7" aria-hidden />
            </div>
            <h3 className="text-base font-semibold text-gray-900">{title}</h3>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-gray-500">{description}</p>
            {action ? <div className="mt-5">{action}</div> : null}
        </div>
    );
}
