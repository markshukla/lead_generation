'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { getDocumentPreviewErrorMessage } from '@/lib/apiUtils';
import { cn } from '@/lib/utils';
import { getDocumentLinkState, resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import {
    documentPreviewRequiresAsyncFetch,
    isApiHostedDocumentUrl,
    openDocumentInNewTab,
    openDocumentPreviewPlaceholder,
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
    /** Label for user-facing preview errors, e.g. "job description" or "resume". */
    resourceName?: string;
    className?: string;
    emptyClassName?: string;
    emptyPlaceholder?: ReactNode;
    unavailableTitle?: string;
    onOpen?: (absoluteUrl: string) => void;
    onUnavailable?: (message: string) => void;
};

const iconButtonClassName =
    'inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-purple-600 transition-colors cursor-pointer hover:bg-purple-50 hover:text-purple-700 active:bg-purple-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/30 disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent disabled:hover:text-gray-300';

const labeledButtonClassName =
    'inline-flex shrink-0 items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/30 disabled:cursor-not-allowed disabled:opacity-60';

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
    resourceName = 'document',
    className,
    emptyClassName = 'text-gray-300',
    emptyPlaceholder = '—',
    unavailableTitle = 'Document unavailable',
    onOpen,
    onUnavailable,
}: DocumentOpenButtonProps) {
    const [isOpening, setIsOpening] = useState(false);
    const { status, link } = getDocumentLinkState(href);

    if (status === 'missing') {
        return <span className={emptyClassName}>{emptyPlaceholder}</span>;
    }

    const canOpen = status === 'ready' && link !== null;
    const buttonTitle = canOpen ? title : unavailableTitle;
    const previewErrorOptions = { resourceName };

    const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        event.preventDefault();

        if (!canOpen || !link || isOpening) {
            if (!canOpen || !link) {
                onUnavailable?.(`This ${resourceName} is unavailable.`);
            }
            return;
        }

        onOpen?.(link.absoluteUrl);

        const previewFetchUrl = previewFetchHref ? resolveMediaUrl(previewFetchHref) ?? undefined : undefined;
        const useAuthenticatedPreview = Boolean(
            savedHref && previewFetchUrl && isApiHostedDocumentUrl(previewFetchUrl),
        );
        const needsAsyncPreview = documentPreviewRequiresAsyncFetch({
            absoluteUrl: link.absoluteUrl,
            savedHref: savedHref ?? link.href,
            previewFetchUrl,
        });

        const previewWindow =
            useAuthenticatedPreview || needsAsyncPreview ? openDocumentPreviewPlaceholder() : null;

        if ((useAuthenticatedPreview || needsAsyncPreview) && !previewWindow) {
            onUnavailable?.(
                'Pop-up blocked. Allow pop-ups for this site to view documents in a new tab.',
            );
            return;
        }

        setIsOpening(true);

        void (async () => {
            try {
                if (useAuthenticatedPreview) {
                    await openDocumentInNewTab({
                        file: null,
                        savedHref,
                        savedAbsoluteUrl: previewFetchUrl,
                        prepareDownloadInPreviewTab,
                        previewWindow,
                    });
                    return;
                }

                await openSavedDocumentInNewTab(link.absoluteUrl, savedHref ?? link.href, {
                    previewWindow,
                });
            } catch (err) {
                previewWindow?.close();
                onUnavailable?.(getDocumentPreviewErrorMessage(err, previewErrorOptions));
            } finally {
                setIsOpening(false);
            }
        })();
    };

    return (
        <button
            type="button"
            title={buttonTitle}
            aria-label={buttonTitle}
            disabled={!canOpen || isOpening}
            aria-disabled={!canOpen || isOpening}
            aria-busy={isOpening}
            onClick={handleClick}
            className={cn(className ? labeledButtonClassName : iconButtonClassName, className)}
        >
            {isOpening ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : children}
        </button>
    );
}
