'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { getApiError } from '@/lib/apiUtils';
import { jobsService, type Job } from '@/modules/jobs/services/jobsService';
import { JobReferLinksEditor } from '@/modules/jobs/components/JobReferLinksEditor';
import {
    validateJobReferLinksList,
} from '@/modules/jobs/validation/jobReferLinkValidation';

type Props = {
    open: boolean;
    jobId: number;
    jobTitle?: string;
    initialLinks?: string[];
    onClose: () => void;
    onSaved?: (job: Job) => void;
};

function linksEqual(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((value, index) => value === b[index]);
}

export function JobReferLinksModal({
    open,
    jobId,
    jobTitle,
    initialLinks = [],
    onClose,
    onSaved,
}: Props) {
    const [links, setLinks] = useState<string[]>(initialLinks);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const dialogRef = useRef<HTMLDivElement>(null);
    const initialSnapshot = useRef<string[]>(initialLinks);

    useEffect(() => {
        if (!open) return;
        const next = initialLinks ?? [];
        setLinks(next);
        initialSnapshot.current = next;
        setError(null);
    }, [open, initialLinks]);

    const isDirty = !linksEqual(links, initialSnapshot.current);

    const requestClose = useCallback(() => {
        if (saving) return;
        if (isDirty && !window.confirm('Discard unsaved job refer link changes?')) {
            return;
        }
        onClose();
    }, [isDirty, onClose, saving]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                requestClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, requestClose]);

    useEffect(() => {
        if (!open) return;
        const focusable = dialogRef.current?.querySelector<HTMLElement>(
            'textarea, button:not([disabled])',
        );
        focusable?.focus();
    }, [open]);

    if (!open) return null;

    const handleSave = async () => {
        let normalized: string[];
        try {
            normalized = validateJobReferLinksList(links);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Invalid job refer links.');
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const updated = await jobsService.updateJob(jobId, { job_refer_links: normalized });
            onSaved?.(updated);
            onClose();
        } catch (err) {
            setError(getApiError(err) || 'Failed to save job refer links.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
            onClick={requestClose}
        >
            <div
                ref={dialogRef}
                className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="job-refer-links-modal-title"
            >
                <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-4 py-3">
                    <div className="min-w-0">
                        <h2 id="job-refer-links-modal-title" className="text-base font-semibold text-gray-900">
                            Job Refer Links
                        </h2>
                        {jobTitle ? <p className="truncate text-xs text-gray-500">{jobTitle}</p> : null}
                    </div>
                    <button
                        type="button"
                        onClick={requestClose}
                        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Close job refer links"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                    <JobReferLinksEditor
                        value={links}
                        onChange={(next) => {
                            setLinks(next);
                            if (error) setError(null);
                        }}
                        disabled={saving}
                        error={error}
                    />
                </div>
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-100 px-4 py-3">
                    <button
                        type="button"
                        onClick={requestClose}
                        disabled={saving}
                        className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleSave()}
                        disabled={saving}
                        className="inline-flex items-center gap-2 rounded-lg bg-purple-600 px-3 py-2 text-sm font-medium text-white hover:bg-purple-700 disabled:opacity-50"
                    >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                        Save links
                    </button>
                </div>
            </div>
        </div>
    );
}
