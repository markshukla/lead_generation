'use client';

import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Job } from '@/modules/jobs/services/jobsService';
import { cn } from '@/lib/utils';
import { TABLE_HEADER_BG_CLASS, TABLE_HEADER_BORDER_CLASS } from '@/shared/table/tableStyles';

type Props = {
    open: boolean;
    onClose: () => void;
    companyName: string;
    jobTitle: string;
    openings: Job[];
    bestMatchCounts: Record<number, number>;
    countsLoading?: boolean;
    onOpenShortListed: (job: Job) => void;
};

function formatSalary(job: Job): string {
    const min = job.salary_min;
    const max = job.salary_max;
    const currency = job.salary_currency?.trim() || '';
    if (min == null && max == null) return '—';
    const fmt = (n: number) => n.toLocaleString();
    if (min != null && max != null) {
        return `${currency ? `${currency} ` : ''}${fmt(min)} – ${fmt(max)}`.trim();
    }
    if (min != null) return `${currency ? `${currency} ` : ''}${fmt(min)}`.trim();
    return `${currency ? `${currency} ` : ''}${fmt(max!)}`.trim();
}

function formatExperience(job: Job): string {
    const min = job.experience_min;
    const max = job.experience_max;
    if (min == null && max == null) return '—';
    if (min != null && max != null) return `${min} – ${max}`;
    return String(min ?? max);
}

export function RelatedJobOpeningsModal({
    open,
    onClose,
    companyName,
    jobTitle,
    openings,
    bestMatchCounts,
    countsLoading = false,
    onOpenShortListed,
}: Props) {
    if (!open) return null;

    return (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50">
            <div
                className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl"
                role="dialog"
                aria-modal="true"
                aria-labelledby="related-openings-title"
            >
                <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-4">
                    <div>
                        <h2 id="related-openings-title" className="text-lg font-semibold text-gray-900">
                            Related openings
                        </h2>
                        <p className="mt-0.5 text-sm text-gray-500">
                            {jobTitle} · {companyName} · {openings.length} opening{openings.length !== 1 ? 's' : ''}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                        aria-label="Close"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="overflow-auto flex-1 px-6 py-4">
                    <table className="w-full min-w-[640px] text-sm">
                        <thead className={TABLE_HEADER_BG_CLASS}>
                            <tr className={cn(TABLE_HEADER_BORDER_CLASS, 'text-left text-xs font-semibold uppercase tracking-wide text-gray-500')}>
                                <th className="pb-2 pr-3">Short Listed</th>
                                <th className="pb-2 pr-3">Job ID</th>
                                <th className="pb-2 pr-3">Location</th>
                                <th className="pb-2 pr-3">Salary</th>
                                <th className="pb-2 pr-3">Exp.</th>
                                <th className="pb-2 pr-3">Status</th>
                                <th className="pb-2 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            {openings.map((job) => (
                                <tr key={job.id} className="border-b border-gray-50 last:border-0">
                                    <td className="py-3 pr-3">
                                        {countsLoading ? (
                                            <Loader2 className="h-4 w-4 animate-spin text-purple-600" aria-hidden />
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => onOpenShortListed(job)}
                                                className={cn(
                                                    'rounded-md px-2 py-0.5 text-base font-bold tabular-nums',
                                                    'text-purple-700 hover:bg-purple-50 hover:underline',
                                                    'focus:outline-none focus:ring-2 focus:ring-purple-400',
                                                )}
                                                title="View short listed candidates for this opening"
                                            >
                                                {bestMatchCounts[job.id] ?? 0}
                                            </button>
                                        )}
                                    </td>
                                    <td className="py-3 pr-3 font-medium text-gray-900">
                                        {job.client_job_id ?? `#${job.id}`}
                                    </td>
                                    <td className="py-3 pr-3 text-gray-600">{job.job_location ?? '—'}</td>
                                    <td className="py-3 pr-3 whitespace-nowrap text-gray-600 tabular-nums">
                                        {formatSalary(job)}
                                    </td>
                                    <td className="py-3 pr-3 text-gray-600 tabular-nums">{formatExperience(job)}</td>
                                    <td className="py-3 pr-3 capitalize text-gray-600">
                                        {(job.status ?? 'open').replace(/_/g, ' ')}
                                    </td>
                                    <td className="py-3 text-right">
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => onOpenShortListed(job)}
                                        >
                                            View short listed
                                        </Button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="flex justify-end border-t border-gray-100 px-6 py-4">
                    <Button type="button" variant="secondary" onClick={onClose}>
                        Close
                    </Button>
                </div>
            </div>
        </div>
    );
}
