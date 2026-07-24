'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, FileText, Loader2, Trash2, Upload, X } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import {
    buildEmbeddedDocumentPreview,
    openDocumentInNewTab,
    pdfPreviewIframeSrc,
} from '@/modules/candidates/utils/documentPreview';
import { getDocumentPreviewErrorMessage } from '@/lib/apiUtils';
import { resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import { resumeFilename } from '@/modules/benchpool/utils/formatters';
import { cn } from '@/lib/utils';

export function ResumePreviewModal({
    open,
    candidateId,
    candidateName,
    resumeUrl,
    onClose,
}: {
    open: boolean;
    candidateId: number | string;
    candidateName: string;
    resumeUrl?: string | null;
    onClose: () => void;
}) {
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
            const previewUrl = resolveMediaUrl(benchpoolService.resumeFileUrl(candidateId)) ?? undefined;
            const preview = await buildEmbeddedDocumentPreview({
                file: null,
                savedAbsoluteUrl: previewUrl,
                savedHref: resumeUrl ?? undefined,
            });
            setIframeSrc(pdfPreviewIframeSrc(preview.url, null, resumeUrl ?? undefined));
            setRevoke(() => preview.revoke);
        } catch (err) {
            setError(getDocumentPreviewErrorMessage(err, { resourceName: 'resume' }));
        } finally {
            setLoading(false);
        }
    }, [candidateId, open, resumeUrl]);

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

    const filename = resumeFilename(resumeUrl) ?? 'Resume';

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
                                {filename}
                            </h2>
                            <p className="truncate text-xs text-gray-500">{candidateName}</p>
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
                            title={`Resume preview for ${candidateName}`}
                            src={iframeSrc}
                            className="h-full w-full border-0 bg-white"
                        />
                    ) : null}
                </div>
            </div>
        </ModalBackdrop>
    );
}

export function ResumeSection({
    candidateId,
    resumeUrl,
    updatedAt,
    onReplace,
    onDelete,
    onPreview,
    isDeleting,
    className,
}: {
    candidateId: number | string;
    resumeUrl?: string | null;
    updatedAt?: string | null;
    onReplace: () => void;
    onDelete: () => void;
    onPreview: () => void;
    isDeleting?: boolean;
    className?: string;
}) {
    const filename = resumeFilename(resumeUrl);

    const handleDownload = () => {
        void openDocumentInNewTab({
            file: null,
            savedHref: resumeUrl || undefined,
            savedAbsoluteUrl: resolveMediaUrl(benchpoolService.resumeFileUrl(candidateId)) ?? undefined,
        });
    };

    if (!resumeUrl) {
        return (
            <div className={cn('rounded-xl border border-dashed border-gray-200 bg-gray-50 p-5 text-center', className)}>
                <FileText className="mx-auto h-8 w-8 text-gray-300" aria-hidden />
                <p className="mt-2 text-sm font-medium text-gray-700">No resume uploaded</p>
                <p className="mt-1 text-xs text-gray-500">Upload a resume to preview and share with clients.</p>
                <button
                    type="button"
                    onClick={onReplace}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-700"
                >
                    <Upload className="h-4 w-4" aria-hidden />
                    Upload Resume
                </button>
            </div>
        );
    }

    return (
        <div className={cn('rounded-xl border border-gray-100 bg-white p-4 shadow-sm', className)}>
            <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                    <FileText className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900">{filename}</p>
                    {updatedAt ? (
                        <p className="text-xs text-gray-500">Updated {new Date(updatedAt).toLocaleDateString()}</p>
                    ) : null}
                </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
                <button
                    type="button"
                    onClick={onPreview}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                    <Eye className="h-3.5 w-3.5" aria-hidden />
                    Preview
                </button>
                <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    Download
                </button>
                <button
                    type="button"
                    onClick={onReplace}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                    <Upload className="h-3.5 w-3.5" aria-hidden />
                    Replace
                </button>
                <button
                    type="button"
                    onClick={onDelete}
                    disabled={isDeleting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    {isDeleting ? 'Deleting…' : 'Delete'}
                </button>
            </div>
        </div>
    );
}
