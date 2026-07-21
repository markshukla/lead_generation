'use client';

import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { getDocumentLinkState, resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import {
    isApiHostedDocumentUrl,
    openDocumentInNewTab,
    openSavedDocumentInNewTab,
} from '@/modules/candidates/utils/documentPreview';

export type DocumentOpenButtonProps = {
    href: string | null | undefined;
    title: string;
    children: ReactNode;
    /** Stored filename/path for extension detection on authenticated API streams. */
    savedHref?: string | null;
    /** Optional authenticated same-origin URL to fetch preview bytes (avoids S3 CORS). */
    previewFetchHref?: string | null;
    /** When true, prepare the final download URL inside the preview tab before the user clicks. */
    prepareDownloadInPreviewTab?: boolean;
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
    savedHref,
    previewFetchHref,
    prepareDownloadInPreviewTab = false,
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
        const previewFetchUrl = previewFetchHref ? resolveMediaUrl(previewFetchHref) : undefined;
        if (savedHref && previewFetchUrl && isApiHostedDocumentUrl(previewFetchUrl)) {
            void openDocumentInNewTab({
                file: null,
                savedHref,
                savedAbsoluteUrl: previewFetchUrl,
                prepareDownloadInPreviewTab,
            }).catch(() => {
                // Never fall back to stored presigned S3 URLs — they expire and break download.
                onUnavailable?.();
            });
            return;
        }
        openSavedDocumentInNewTab(link.absoluteUrl, savedHref);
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
