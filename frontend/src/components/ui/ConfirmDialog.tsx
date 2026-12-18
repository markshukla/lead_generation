'use client';

import { useEffect, useId, useRef } from 'react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { cn } from '@/lib/utils';

export type ConfirmDialogProps = {
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    confirmVariant?: 'default' | 'amber' | 'danger';
    overlayClassName?: string;
    /** Disables confirm to prevent duplicate submissions while an async action is in flight. */
    confirmDisabled?: boolean;
    /** Disables cancel while confirm is in flight so the dialog cannot be dismissed mid-request. */
    cancelDisabled?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
};

const CONFIRM_STYLES = {
    default: 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] focus-visible:ring-[var(--accent)]',
    amber: 'bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500',
    danger: 'bg-[var(--danger)] hover:opacity-90 focus-visible:ring-red-500',
};

export function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    confirmVariant = 'default',
    overlayClassName,
    confirmDisabled = false,
    cancelDisabled = false,
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    const titleId = useId();
    const messageId = useId();
    const cancelRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) return;
        cancelRef.current?.focus();

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onCancel();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, onCancel]);

    if (!open) return null;

    return (
        <ModalBackdrop onClose={onCancel} className={cn('z-[110]', overlayClassName)}>
            <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={messageId}
                className="w-full max-w-md rounded-2xl border border-gray-100 bg-white p-6 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <h2 id={titleId} className="text-lg font-semibold text-gray-900">
                    {title}
                </h2>
                <p id={messageId} className="mt-2 text-sm leading-relaxed text-gray-600">
                    {message}
                </p>
                <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button
                        ref={cancelRef}
                        type="button"
                        disabled={cancelDisabled}
                        onClick={onCancel}
                        className="inline-flex h-10 items-center justify-center rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        disabled={confirmDisabled}
                        onClick={onConfirm}
                        className={cn(
                            'inline-flex h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
                            CONFIRM_STYLES[confirmVariant],
                        )}
                    >
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </ModalBackdrop>
    );
}
