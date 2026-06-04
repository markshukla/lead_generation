'use client';

import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { getDocumentLinkState } from '@/modules/candidates/utils/documentLink';
import { openSavedDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';

export type DocumentOpenButtonProps = {
    href: string | null | undefined;
    title: string;
    children: ReactNode;
    className?: string;
    emptyClassName?: string;
    emptyPlaceholder?: ReactNode;
    unavailableTitle?: string;
    onOpen?: (absoluteUrl: string) => void;
    onUnavailable?: () => void;
};

const defaultButtonClassName =
    'inline-flex items-center justify-center rounded-lg p-1.5 text-purple-600 transition-colors hover:bg-purple-50 disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent';

/**
 * Table/action control for opening a saved document in a new tab.
 * Renders a disabled control when the href is missing or invalid.
 */
export function DocumentOpenButton({
    href,
    title,
    children,
    className,
    emptyClassName = 'text-gray-300',
    emptyPlaceholder = '—',
    unavailableTitle = 'Document unavailable',
    onOpen,
    onUnavailable,
}: DocumentOpenButtonProps) {
    const { status, link } = getDocumentLinkState(href);

    if (status === 'missing') {
        return <span className={emptyClassName}>{emptyPlaceholder}</span>;
    }

    const canOpen = status === 'ready' && link !== null;
    const buttonTitle = canOpen ? title : unavailableTitle;

    const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        if (!canOpen || !link) {
            onUnavailable?.();
            return;
        }
        onOpen?.(link.absoluteUrl);
        openSavedDocumentInNewTab(link.absoluteUrl);
    };

    return (
        <button
            type="button"
            title={buttonTitle}
            disabled={!canOpen}
            aria-disabled={!canOpen}
            onClick={handleClick}
            className={cn(defaultButtonClassName, className)}
        >
            {children}
        </button>
    );
}
