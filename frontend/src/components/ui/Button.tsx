import React, { forwardRef } from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
    size?: 'sm' | 'md' | 'lg';
    isLoading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant = 'primary', size = 'md', isLoading, children, disabled, ...props }, ref) => {
        return (
            <button
                ref={ref}
                disabled={disabled || isLoading}
                className={cn(
                    'ui-focus inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] border font-semibold transition-all duration-150 active:scale-[0.985] disabled:opacity-50 disabled:pointer-events-none',
                    {
                        'border-[var(--accent)] bg-[var(--accent)] text-[var(--text-inverse)] hover:bg-[var(--accent-hover)]': variant === 'primary',
                        'border-[var(--accent-muted)] bg-[var(--accent-soft)] text-[var(--accent-strong)] hover:bg-[var(--accent-muted)]': variant === 'secondary',
                        'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]': variant === 'outline',
                        'border-transparent bg-transparent text-[var(--text)] hover:bg-[var(--surface-muted)]': variant === 'ghost',
                        'border-[var(--danger)] bg-[var(--danger)] text-[var(--text-inverse)] hover:opacity-90': variant === 'danger',
                        'h-8 px-3 text-xs': size === 'sm',
                        'h-10 px-4 py-2 text-sm': size === 'md',
                        'h-12 px-6 text-base': size === 'lg',
                    },
                    className,
                )}
                {...props}
            >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {children}
            </button>
        );
    },
);

Button.displayName = 'Button';
