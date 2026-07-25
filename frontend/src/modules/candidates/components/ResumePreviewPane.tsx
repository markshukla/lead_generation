'use client';

import { ExternalLink, Loader2, X } from 'lucide-react';
import { pdfPreviewIframeSrc } from '@/modules/candidates/utils/documentPreview';
import { cn } from '@/lib/utils';

type ResumePreviewPaneProps = {
    previewUrl: string | null;
    loading: boolean;
    sandboxed: boolean;
    resumeFile: File | null;
    savedHref?: string | null;
    onDismiss: () => void;
    onOpenInNewTab: () => void;
    className?: string;
};

export function ResumePreviewPane({
    previewUrl,
    loading,
    sandboxed,
    resumeFile,
    savedHref,
    onDismiss,
    onOpenInNewTab,
    className,
}: ResumePreviewPaneProps) {
    return (
        <div
            className={cn(
                'col-span-full row-start-3 flex min-h-[min(44vh,420px)] min-w-0 w-full flex-1 shrink-0 flex-col border-t border-slate-200 lg:col-span-1 lg:row-span-2 lg:row-start-2 lg:col-start-2 lg:min-h-0 lg:border-t-0 lg:border-l lg:border-slate-200',
                className,
            )}
            role="region"
            aria-label="Resume preview"
        >
            <div className="relative flex min-h-0 flex-1 flex-col bg-slate-900/90 p-1.5 sm:p-2 lg:rounded-br-2xl">
                <div className="group absolute right-1.5 top-1.5 z-20 flex items-start justify-end p-2 sm:right-2 sm:top-2">
                    <div
                        className={cn(
                            'pointer-events-auto flex gap-0.5 rounded-lg border border-white/10 bg-black/45 p-0.5 shadow-sm backdrop-blur-sm',
                            'opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100',
                            '[@media(hover:none)]:opacity-100',
                        )}
                    >
                        <button
                            type="button"
                            onClick={onOpenInNewTab}
                            className="rounded-md p-2 text-white/95 transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                            title="Open in new tab"
                            aria-label="Open resume in new tab"
                        >
                            <ExternalLink className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                            type="button"
                            onClick={onDismiss}
                            className="rounded-md p-2 text-white/95 transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                            aria-label="Close preview"
                            title="Close preview"
                        >
                            <X className="h-4 w-4" aria-hidden />
                        </button>
                    </div>
                </div>
                {loading ? (
                    <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/60">
                        <Loader2 className="h-9 w-9 animate-spin text-white" aria-hidden />
                    </div>
                ) : null}
                {previewUrl ? (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-white shadow-md ring-1 ring-white/10">
                        <iframe
                            src={pdfPreviewIframeSrc(previewUrl, resumeFile, savedHref ?? undefined)}
                            title="Resume preview document"
                            className="h-full min-h-[min(52dvh,560px)] w-full flex-1 border-0 bg-white lg:min-h-0"
                            sandbox={sandboxed ? '' : undefined}
                        />
                    </div>
                ) : null}
            </div>
        </div>
    );
}
