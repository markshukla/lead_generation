'use client';

import type { ReactNode } from 'react';
import { Loader2, Save } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SaveStatusIndicator, type SaveStatus } from '@/components/ui/SaveStatusIndicator';

export type FormActionFooterPrimaryAction = {
    label: string;
    onClick?: () => void;
    disabled?: boolean;
    loading?: boolean;
    ariaLabel?: string;
    /** Defaults to Save icon */
    icon?: ReactNode;
    /** Use `submit` with `form` to commit a remote form by id */
    type?: 'button' | 'submit';
    form?: string;
};

export type FormActionFooterProps = {
    /** Left slot — pagination, record counts, etc. */
    leading?: React.ReactNode;
    /** Omit to hide the status indicator */
    saveStatus?: SaveStatus;
    saveStatusLabel?: string;
    /** Rendered between status and primary action (e.g. + New, Delete) */
    secondaryActions?: React.ReactNode;
    primaryAction?: FormActionFooterPrimaryAction;
    /** Pin to bottom of a flex column; stays visible while content scrolls */
    sticky?: boolean;
    className?: string;
};

export function FormActionFooter({
    leading,
    saveStatus,
    saveStatusLabel,
    secondaryActions,
    primaryAction,
    sticky = true,
    className,
}: FormActionFooterProps) {
    const showActions = Boolean(secondaryActions || primaryAction);
    const showStatus = saveStatus !== undefined;

    if (!leading && !showStatus && !showActions) {
        return null;
    }

    return (
        <div
            className={cn(
                'shrink-0 border-t border-gray-200 bg-white/95 backdrop-blur-sm',
                sticky && 'sticky bottom-0 z-20',
                className,
            )}
        >
            <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-3.5">
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                    {leading ? <div className="min-w-0 text-xs text-gray-500">{leading}</div> : null}
                    {showStatus ? (
                        <SaveStatusIndicator status={saveStatus!} label={saveStatusLabel} />
                    ) : null}
                </div>

                {showActions ? (
                    <div
                        className={cn(
                            'flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end',
                            secondaryActions && primaryAction && 'sm:gap-3',
                        )}
                    >
                        {secondaryActions ? (
                            <div className="flex flex-wrap items-center justify-end gap-2">{secondaryActions}</div>
                        ) : null}

                        {primaryAction ? (
                            <div
                                className={cn(
                                    'flex items-center justify-end',
                                    secondaryActions && 'sm:border-l sm:border-gray-200 sm:pl-3',
                                )}
                            >
                                <button
                                    type={primaryAction.type ?? 'button'}
                                    form={primaryAction.form}
                                    onClick={primaryAction.onClick}
                                    disabled={primaryAction.disabled || primaryAction.loading}
                                    aria-label={primaryAction.ariaLabel ?? primaryAction.label}
                                    aria-busy={primaryAction.loading || undefined}
                                    className={cn(
                                        'inline-flex h-10 min-w-[7.5rem] items-center justify-center gap-2 rounded-[var(--radius-sm)] px-5 text-sm font-semibold text-[var(--text-inverse)] shadow-xs transition',
                                        'bg-[var(--accent)] hover:bg-[var(--accent-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2',
                                        'disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none',
                                        primaryAction.loading && 'opacity-90',
                                    )}
                                >
                                    {primaryAction.loading ? (
                                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
                                    ) : (
                                        primaryAction.icon ?? <Save className="h-4 w-4 shrink-0" aria-hidden />
                                    )}
                                    {primaryAction.loading ? 'Saving…' : primaryAction.label}
                                </button>
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
