import type { MouseEvent } from 'react';
import {
    getDocumentLinkState,
    resolveDocumentLink,
    type ResolvedDocumentLink,
} from '@/modules/candidates/utils/documentLink';
import { openSavedDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';

export type DocumentOpenHandlerOptions = {
    onOpened?: (link: ResolvedDocumentLink) => void;
    onUnavailable?: () => void;
};

/** Opens a resolved document in a new tab; returns whether a tab was attempted. */
export function openDocumentHrefInNewTab(href: string | null | undefined): boolean {
    const link = resolveDocumentLink({ href });
    if (!link) return false;
    openSavedDocumentInNewTab(link.absoluteUrl);
    return true;
}

/** Reusable click handler for tables/modals (stops propagation, no-ops when unavailable). */
export function createDocumentOpenClickHandler(
    href: string | null | undefined,
    options?: DocumentOpenHandlerOptions,
): (event: MouseEvent) => void {
    return (event) => {
        event.stopPropagation();
        const { status, link } = getDocumentLinkState(href);
        if (status !== 'ready' || !link) {
            options?.onUnavailable?.();
            return;
        }
        options?.onOpened?.(link);
        openSavedDocumentInNewTab(link.absoluteUrl);
    };
}
