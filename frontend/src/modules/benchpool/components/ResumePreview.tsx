'use client';

import { Download, Eye, FileText, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import { resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import { openResumeDocumentSafely } from '@/modules/candidates/utils/openResumeDocument';
import { resumeFilename } from '@/modules/benchpool/utils/formatters';
import { cn } from '@/lib/utils';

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
        void openResumeDocumentSafely(
            {
                file: null,
                savedHref: resumeUrl || undefined,
                savedAbsoluteUrl: resolveMediaUrl(benchpoolService.resumeFileUrl(candidateId)) ?? undefined,
            },
            (message) => toast.error(message),
        );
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
