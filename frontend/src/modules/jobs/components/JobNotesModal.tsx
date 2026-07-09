'use client';

import { X } from 'lucide-react';
import { CandidateNotesPanel } from '@/modules/candidates/components/CandidateNotesPanel';

type Props = {
    open: boolean;
    jobId: number;
    jobTitle?: string;
    onClose: () => void;
};

export function JobNotesModal({ open, jobId, jobTitle, onClose }: Props) {
    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
            onClick={onClose}
        >
            <div
                className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="job-notes-modal-title"
            >
                <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-4 py-3">
                    <div className="min-w-0">
                        <h2 id="job-notes-modal-title" className="text-base font-semibold text-gray-900">
                            Job Notes
                        </h2>
                        {jobTitle ? <p className="truncate text-xs text-gray-500">{jobTitle}</p> : null}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Close job notes"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                    <CandidateNotesPanel
                        jobDescriptionId={jobId}
                        textareaId={`job-notes-editor-${jobId}`}
                        actionsPlacement="inline"
                    />
                </div>
            </div>
        </div>
    );
}
