'use client';

import { Archive, Download, Mail, Trash2, UserPlus, GitBranch } from 'lucide-react';
import { ComingSoonButton } from '@/modules/benchpool/components/ComingSoonButton';
import { cn } from '@/lib/utils';

export function BulkToolbar({
    selectedCount,
    onDelete,
    onDownloadResumes,
    isDownloading,
    className,
}: {
    selectedCount: number;
    onDelete: () => void;
    onDownloadResumes: () => void;
    isDownloading?: boolean;
    className?: string;
}) {
    if (selectedCount === 0) return null;

    return (
        <div
            className={cn(
                'flex flex-wrap items-center gap-2 rounded-xl border border-purple-100 bg-purple-50/80 px-4 py-2.5 shadow-sm',
                className,
            )}
            role="toolbar"
            aria-label="Bulk actions"
        >
            <span className="text-sm font-semibold text-purple-900">
                {selectedCount} selected
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={onDownloadResumes}
                    disabled={isDownloading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-sm ring-1 ring-gray-200 transition hover:bg-gray-50 disabled:opacity-50"
                >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    {isDownloading ? 'Downloading…' : 'Download Resumes'}
                </button>
                <ComingSoonButton className="px-3 py-1.5 text-xs">
                    <UserPlus className="h-3.5 w-3.5" aria-hidden />
                    Assign Recruiter
                </ComingSoonButton>
                <ComingSoonButton className="px-3 py-1.5 text-xs">
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                    Send Email
                </ComingSoonButton>
                <ComingSoonButton className="px-3 py-1.5 text-xs">
                    <GitBranch className="h-3.5 w-3.5" aria-hidden />
                    Move to Pipeline
                </ComingSoonButton>
                <ComingSoonButton className="px-3 py-1.5 text-xs">
                    <Archive className="h-3.5 w-3.5" aria-hidden />
                    Archive
                </ComingSoonButton>
                <button
                    type="button"
                    onClick={onDelete}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    Delete
                </button>
            </div>
        </div>
    );
}
