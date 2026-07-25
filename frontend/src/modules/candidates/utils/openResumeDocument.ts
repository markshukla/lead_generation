import { getDocumentPreviewErrorMessage } from '@/lib/apiUtils';
import { openDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';

export type OpenResumeDocumentOptions = {
    file?: File | null;
    savedHref?: string | null;
    savedAbsoluteUrl?: string;
    resourceName?: string;
};

/**
 * Opens a resume in a new tab with the shared Candidates preview pipeline.
 * Never throws — returns false and invokes onError when preview fails.
 */
export async function openResumeDocumentSafely(
    options: OpenResumeDocumentOptions,
    onError?: (message: string) => void,
): Promise<boolean> {
    try {
        await openDocumentInNewTab({
            file: options.file ?? null,
            savedHref: options.savedHref,
            savedAbsoluteUrl: options.savedAbsoluteUrl,
        });
        return true;
    } catch (err) {
        onError?.(
            getDocumentPreviewErrorMessage(err, {
                resourceName: options.resourceName ?? 'resume',
            }),
        );
        return false;
    }
}
