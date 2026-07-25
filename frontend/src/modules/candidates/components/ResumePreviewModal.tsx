'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, X } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import {
    buildEmbeddedDocumentPreview,
    pdfPreviewIframeSrc,
} from '@/modules/candidates/utils/documentPreview';
import { getDocumentPreviewErrorMessage } from '@/lib/apiUtils';

type ResumePreviewModalProps = {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    file?: File | null;
    savedHref?: string | null;
    previewFetchHref?: string | null;
};

export function ResumePreviewModal({
    open,
    onClose,
    title,
    subtitle,
    file = null,
    savedHref,
    previewFetchHref,
}: ResumePreviewModalProps) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [iframeSrc, setIframeSrc] = useState<string | null>(null);
    const [revoke, setRevoke] = useState<(() => void) | null>(null);

    const loadPreview = useCallback(async () => {
        if (!open) return;
        setLoading(true);
        setError(null);
        setRevoke((prev) => {
            prev?.();
            return null;
        });
        setIframeSrc(null);
        try {
            const preview = await buildEmbeddedDocumentPreview({
                file,
                savedAbsoluteUrl: previewFetchHref ?? undefined,
                savedHref: savedHref ?? undefined,
            });
            setIframeSrc(pdfPreviewIframeSrc(preview.url, file, savedHref ?? undefined));
            setRevoke(() => preview.revoke);
        } catch (err) {
            setError(getDocumentPreviewErrorMessage(err, { resourceName: 'resume' }));
        } finally {
            setLoading(false);
        }
    }, [file, open, previewFetchHref, savedHref]);

    useEffect(() => {
        void loadPreview();
    }, [loadPreview]);

    useEffect(() => {
        return () => {
            revoke?.();
        };
    }, [revoke]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <ModalBackdrop onClose={onClose} className="z-[120]">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="resume-preview-title"
                className="flex h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <header className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-red-600">
                            <FileText className="h-5 w-5" aria-hidden />
                        </div>
                        <div className="min-w-0">
                            <h2 id="resume-preview-title" className="truncate text-base font-semibold text-gray-900">
                                {title}
                            </h2>
                            {subtitle ? <p className="truncate text-xs text-gray-500">{subtitle}</p> : null}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close preview"
                        className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    >
                        <X className="h-5 w-5" aria-hidden />
                    </button>
                </header>
                <div className="relative min-h-0 flex-1 bg-gray-50">
                    {loading ? (
                        <div className="flex h-full items-center justify-center">
                            <Loader2 className="h-8 w-8 animate-spin text-purple-600" aria-hidden />
                            <span className="sr-only">Loading preview</span>
                        </div>
                    ) : error ? (
                        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                            <p className="text-sm text-gray-600">{error}</p>
                            <button
                                type="button"
                                onClick={() => void loadPreview()}
                                className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-700"
                            >
                                Retry
                            </button>
                        </div>
                    ) : iframeSrc ? (
                        <iframe
                            title={`Resume preview for ${subtitle ?? title}`}
                            src={iframeSrc}
                            className="h-full w-full border-0 bg-white"
                        />
                    ) : null}
                </div>
            </div>
        </ModalBackdrop>
    );
}
