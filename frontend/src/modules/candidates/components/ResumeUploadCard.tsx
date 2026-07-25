'use client';

import { useRef, useState } from 'react';
import { Eye, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import {
    isAcceptedResumeFile,
    RESUME_ACCEPT,
    RESUME_ACCEPT_LABEL,
    validateResumeFileSize,
} from '@/modules/candidates/utils/resumeUploadValidation';
import type { ResumeUploadLimits } from '@/services/uploadConfigService';
import { cn } from '@/lib/utils';

export type ResumeUploadCardProps = {
    file: File | null;
    onFileChange: (file: File | null) => void;
    savedUrl?: string | null;
    stripSaved: boolean;
    onStripSaved: () => void;
    /** Undo “remove on save” without closing the modal. */
    onCancelStrip?: () => void;
    error?: string;
    inputKey: number;
    lockAttachment?: boolean;
    disabled?: boolean;
    onPreview: () => void | Promise<void>;
    previewLoading?: boolean;
    onRejectedFile?: (message: string) => void;
    onLockedRemove?: () => void;
    resumeUploadLimits?: ResumeUploadLimits;
    className?: string;
};

/**
 * Shared resume attach / replace / preview / remove UI.
 * File-management only — no parsing, autofill, or ATS logic.
 */
export function ResumeUploadCard({
    file,
    onFileChange,
    savedUrl,
    stripSaved,
    onStripSaved,
    onCancelStrip,
    error,
    inputKey,
    lockAttachment = false,
    disabled = false,
    onPreview,
    previewLoading = false,
    onRejectedFile,
    onLockedRemove,
    resumeUploadLimits,
    className,
}: ResumeUploadCardProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [isDraggingOver, setIsDraggingOver] = useState(false);
    const hasSavedShowing = Boolean(savedUrl && !stripSaved);
    const canPreview = Boolean(file || hasSavedShowing);
    const displayName = file?.name ?? (hasSavedShowing ? savedUrl?.split('/').pop() || 'Saved resume' : null);
    const hasAttachment = Boolean(file || hasSavedShowing);
    const subtitle =
        stripSaved && savedUrl
            ? 'Marked for removal on save — attach a file to replace.'
            : displayName ?? `${RESUME_ACCEPT_LABEL} — attach a file`;

    const chooseFile = (nextFile: File | null) => {
        if (disabled) return;
        if (nextFile && !isAcceptedResumeFile(nextFile)) {
            onRejectedFile?.(`Only ${RESUME_ACCEPT_LABEL} resumes are supported.`);
            return;
        }
        if (nextFile) {
            const sizeError = validateResumeFileSize(nextFile, resumeUploadLimits);
            if (sizeError) {
                onRejectedFile?.(sizeError);
                return;
            }
        }
        onFileChange(nextFile);
    };

    const handlePreview = () => {
        void onPreview();
    };

    const handleRemove = () => {
        if (disabled) return;
        if (file) {
            chooseFile(null);
            return;
        }
        if (hasSavedShowing) onStripSaved();
    };

    const dragEnabled = !lockAttachment && !disabled;

    return (
        <div className={cn('w-full min-w-0 sm:w-[min(100%,17.5rem)] shrink-0', className)}>
            <div
                onDragEnter={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    setIsDraggingOver(true);
                }}
                onDragOver={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    setIsDraggingOver(true);
                }}
                onDragLeave={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    const relatedTarget = e.relatedTarget;
                    if (relatedTarget instanceof Node && e.currentTarget.contains(relatedTarget)) return;
                    setIsDraggingOver(false);
                }}
                onDrop={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    setIsDraggingOver(false);
                    chooseFile(e.dataTransfer.files?.[0] ?? null);
                }}
                className={cn(
                    'rounded-xl border p-3 shadow-sm transition-colors',
                    isDraggingOver
                        ? 'border-purple-300 bg-purple-50/60'
                        : error
                          ? 'border-red-200 bg-red-50/40'
                          : 'border-gray-200/90 bg-gradient-to-b from-gray-50/90 to-white',
                )}
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                            <FileText className="h-4 w-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                            <p className="text-xs font-semibold text-gray-900">Resume</p>
                            <p
                                className={cn(
                                    'truncate text-[11px] leading-snug',
                                    stripSaved && savedUrl ? 'text-amber-700/90' : 'text-gray-500',
                                )}
                                title={subtitle}
                            >
                                {subtitle}
                            </p>
                        </div>
                    </div>
                    {stripSaved && savedUrl ? (
                        <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                            Removing
                        </span>
                    ) : hasAttachment ? (
                        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                            {lockAttachment ? 'Bulk file' : 'Attached'}
                        </span>
                    ) : null}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {lockAttachment ? (
                        <>
                            <button
                                type="button"
                                onClick={handlePreview}
                                disabled={!canPreview || previewLoading}
                                title="Preview"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                            >
                                {previewLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                ) : (
                                    <Eye className="h-4 w-4" aria-hidden />
                                )}
                                <span className="sr-only">Preview resume</span>
                            </button>
                            {onLockedRemove ? (
                                <button
                                    type="button"
                                    onClick={onLockedRemove}
                                    disabled={disabled}
                                    title="Skip this resume"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-white text-red-600 shadow-sm hover:bg-red-50 disabled:pointer-events-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-1"
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    <span className="sr-only">Skip this resume</span>
                                </button>
                            ) : null}
                        </>
                    ) : (
                        <>
                            <input
                                key={inputKey}
                                ref={inputRef}
                                type="file"
                                accept={RESUME_ACCEPT}
                                className="sr-only"
                                disabled={disabled}
                                onChange={(e) => {
                                    chooseFile(e.target.files?.[0] ?? null);
                                    e.target.value = '';
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => inputRef.current?.click()}
                                disabled={disabled}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-purple-700 shadow-sm hover:bg-purple-50/80 disabled:pointer-events-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                            >
                                <Upload className="h-3.5 w-3.5" aria-hidden />
                                {hasAttachment ? 'Replace' : 'Attach file'}
                            </button>
                            <button
                                type="button"
                                onClick={handlePreview}
                                disabled={!canPreview || previewLoading}
                                title="Preview"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                            >
                                {previewLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                ) : (
                                    <Eye className="h-4 w-4" aria-hidden />
                                )}
                                <span className="sr-only">Preview resume</span>
                            </button>
                            {file || hasSavedShowing ? (
                                <button
                                    type="button"
                                    onClick={handleRemove}
                                    title="Remove"
                                    disabled={disabled}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-white text-red-600 shadow-sm hover:bg-red-50 disabled:pointer-events-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-1"
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    <span className="sr-only">Remove resume</span>
                                </button>
                            ) : null}
                        </>
                    )}
                </div>
            </div>
            {stripSaved && savedUrl ? (
                <div className="mt-1.5 flex flex-col gap-1">
                    <p className="text-[11px] text-amber-800">Saved resume will be removed when you save.</p>
                    {onCancelStrip ? (
                        <button
                            type="button"
                            onClick={onCancelStrip}
                            className="self-start rounded text-[11px] font-semibold text-purple-700 hover:text-purple-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                        >
                            Keep saved resume
                        </button>
                    ) : null}
                </div>
            ) : null}
            {error ? <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p> : null}
        </div>
    );
}
