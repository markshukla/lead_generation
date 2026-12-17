import React, { forwardRef } from 'react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
    label?: string;
    error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
    ({ className, label, error, ...props }, ref) => {
        return (
            <div className="w-full">
                {label && (
                    <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">
                        {label}
                        {props.required && <span className="text-[var(--danger)] ml-1">*</span>}
                    </label>
                )}
                <input
                    ref={ref}
                    className={cn(
                        'ui-focus flex h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] transition disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:opacity-70',
                        error && 'border-[var(--danger)]',
                        className,
                    )}
                    {...props}
                />
                {error && <p className="mt-1 text-xs text-[var(--danger)]">{error}</p>}
            </div>
        );
    },
);

Input.displayName = 'Input';
