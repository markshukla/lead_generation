import React from 'react';
import { cn } from '@/lib/utils';

type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'default';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
    variant?: BadgeVariant;
}

export function Badge({ className, variant = 'default', children, ...props }: BadgeProps) {
    return (
        <span
            className={cn(
                'inline-flex items-center rounded-[var(--radius-full)] border px-2 py-0.5 text-xs font-semibold',
                {
                    'border-[var(--success-soft)] bg-[var(--success-soft)] text-[var(--success)]': variant === 'success',
                    'border-[var(--warning-soft)] bg-[var(--warning-soft)] text-[var(--warning)]': variant === 'warning',
                    'border-[var(--danger-soft)] bg-[var(--danger-soft)] text-[var(--danger)]': variant === 'error',
                    'border-[var(--info-soft)] bg-[var(--info-soft)] text-[var(--info)]': variant === 'info',
                    'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]': variant === 'default',
                },
                className,
            )}
            {...props}
        >
            {children}
        </span>
    );
}
