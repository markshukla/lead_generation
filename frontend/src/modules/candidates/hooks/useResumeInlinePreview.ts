'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { buildEmbeddedDocumentPreview } from '@/modules/candidates/utils/documentPreview';

type OpenResumePreviewArgs = {
    file: File | null;
    savedHref?: string | null;
    savedAbsoluteUrl?: string | null;
};

type UseResumeInlinePreviewOptions = {
    onError?: (message: string) => void;
};

export function useResumeInlinePreview({ onError }: UseResumeInlinePreviewOptions = {}) {
    const resumePreviewGenerationRef = useRef(0);
    const resumePreviewRevokeRef = useRef<(() => void) | null>(null);
    const mountedRef = useRef(true);

    const [resumePreviewUrl, setResumePreviewUrl] = useState<string | null>(null);
    const [resumePreviewSandboxed, setResumePreviewSandboxed] = useState(false);
    const [resumePreviewLoading, setResumePreviewLoading] = useState(false);

    const dismissResumePreview = useCallback(() => {
        resumePreviewGenerationRef.current += 1;
        resumePreviewRevokeRef.current?.();
        resumePreviewRevokeRef.current = null;
        setResumePreviewUrl(null);
        setResumePreviewSandboxed(false);
        setResumePreviewLoading(false);
    }, []);

    const openResumePreview = useCallback(
        async ({ file, savedHref, savedAbsoluteUrl }: OpenResumePreviewArgs) => {
            if (!file && !savedHref && !savedAbsoluteUrl) return;

            dismissResumePreview();
            const previewGeneration = resumePreviewGenerationRef.current;
            setResumePreviewLoading(true);

            try {
                const preview = await buildEmbeddedDocumentPreview({
                    file,
                    savedHref: savedHref ?? undefined,
                    savedAbsoluteUrl: savedAbsoluteUrl ?? undefined,
                });
                if (!mountedRef.current || resumePreviewGenerationRef.current !== previewGeneration) {
                    preview.revoke();
                    return;
                }
                resumePreviewRevokeRef.current = preview.revoke;
                setResumePreviewSandboxed(preview.sandboxed);
                setResumePreviewUrl(preview.url);
            } catch {
                if (mountedRef.current && resumePreviewGenerationRef.current === previewGeneration) {
                    onError?.('Could not preview this resume. Try opening it in a new tab.');
                }
            } finally {
                if (mountedRef.current && resumePreviewGenerationRef.current === previewGeneration) {
                    setResumePreviewLoading(false);
                }
            }
        },
        [dismissResumePreview, onError],
    );

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            resumePreviewRevokeRef.current?.();
            resumePreviewRevokeRef.current = null;
        };
    }, []);

    const showResumePreview = resumePreviewLoading || resumePreviewUrl !== null;

    return {
        resumePreviewUrl,
        resumePreviewSandboxed,
        resumePreviewLoading,
        showResumePreview,
        openResumePreview,
        dismissResumePreview,
    };
}
