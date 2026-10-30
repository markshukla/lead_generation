'use client';

import { Plus, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { JobLinkLeadOption } from '@/modules/candidates/bulk/BulkJobLinkSelectors';
import {
    buildLeadOptionsFromJobs,
    formatJobOptionLabel,
    jobsForLeadId,
} from '@/modules/candidates/jobLinkUtils';
import { formatOwnerOptionLabel } from '@/modules/jobs/jobOwnerDisplay';
import type { Job, JobOwner } from '@/modules/jobs/services/jobsService';

export type JobLinkRow = {
    id: string;
    leadId: number | '';
    jobId: number | '';
    coordinatorId?: number | '';
    /** Historical archived/closed link — read-only except remove. */
    readOnly?: boolean;
    companyLabel?: string;
    jobTitleLabel?: string;
    coordinatorLabel?: string;
    status?: string;
    isArchived?: boolean;
};

export function createJobLinkRowId(): string {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID();
    }
    return `job-link-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyJobLinkRow(id = createJobLinkRowId()): JobLinkRow {
    return { id, leadId: '', jobId: '', coordinatorId: '' };
}

const SEL =
    'block w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-md bg-gray-50 text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-500 box-border appearance-auto';
const LB = 'block text-[11px] font-semibold text-gray-600 mb-0.5';

function historicalBadge(row: JobLinkRow): string | null {
    if (row.isArchived) return 'Archived';
    const status = (row.status ?? '').toLowerCase();
    if (status && status !== 'open') {
        return status.replace(/_/g, ' ');
    }
    return 'Historical';
}

type Props = {
    rows: JobLinkRow[];
    onChange: (rows: JobLinkRow[]) => void;
    jobs: Job[];
    leads?: JobLinkLeadOption[];
    coordinatorOptions?: JobOwner[];
    coordinatorsLoading?: boolean;
    coordinatorsError?: string | null;
    jobsLoading?: boolean;
    jobsError?: string | null;
    disabled?: boolean;
    error?: string;
};

export function MultiJobLinkSelectors({
    rows,
    onChange,
    jobs,
    leads,
    coordinatorOptions = [],
    coordinatorsLoading = false,
    coordinatorsError = null,
    jobsLoading = false,
    jobsError = null,
    disabled = false,
    error,
}: Props) {
    const companyOptions = leads ?? buildLeadOptionsFromJobs(jobs);
    const selectedJobIds = new Set(
        rows.map((row) => row.jobId).filter((id): id is number => id !== ''),
    );

    const updateRow = (rowId: string, patch: Partial<JobLinkRow>) => {
        onChange(rows.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
    };

    const removeRow = (rowId: string) => {
        const target = rows.find((row) => row.id === rowId);
        if (rows.length <= 1 && !target?.readOnly) return;
        const next = rows.filter((row) => row.id !== rowId);
        onChange(next.length > 0 ? next : [createEmptyJobLinkRow()]);
    };

    const addRow = () => {
        onChange([...rows, createEmptyJobLinkRow()]);
    };

    return (
        <div className="space-y-2">
            {rows.map((row, index) => {
                const badge = row.readOnly ? historicalBadge(row) : null;

                if (row.readOnly) {
                    return (
                        <div
                            key={row.id}
                            className="flex items-end gap-2 rounded-md border border-amber-200/80 bg-amber-50/50 px-2.5 py-2"
                        >
                            <div className="min-w-0 flex-1 grid w-full grid-cols-1 gap-2 sm:grid-cols-3 sm:items-end sm:gap-3">
                                <div className="min-w-0 w-full">
                                    <span className={LB}>Company name</span>
                                    <p className="truncate px-0.5 text-xs text-gray-800">
                                        {row.companyLabel?.trim() || '—'}
                                    </p>
                                </div>
                                <div className="min-w-0 w-full">
                                    <span className={LB}>Job title</span>
                                    <div className="flex min-w-0 items-center gap-2 px-0.5">
                                        <p className="truncate text-xs text-gray-800">
                                            {row.jobTitleLabel?.trim() || '—'}
                                        </p>
                                        {badge ? (
                                            <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-800">
                                                {badge}
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                                <div className="min-w-0 w-full">
                                    <span className={cn(LB, 'whitespace-nowrap')}>Candidate coordinator</span>
                                    <p className="truncate px-0.5 text-xs text-gray-800">
                                        {row.coordinatorLabel?.trim() || '—'}
                                    </p>
                                </div>
                            </div>
                            {rows.length > 1 || row.readOnly ? (
                                <button
                                    type="button"
                                    onClick={() => removeRow(row.id)}
                                    disabled={disabled}
                                    className={cn(
                                        'mb-0.5 shrink-0 rounded-lg p-2 text-gray-400 transition',
                                        'hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40',
                                    )}
                                    aria-label={`Remove historical job link ${index + 1}`}
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            ) : null}
                        </div>
                    );
                }

                const rowJobs = jobsForLeadId(jobs, row.leadId);
                const takenElsewhere = (jobId: number) =>
                    selectedJobIds.has(jobId) && row.jobId !== jobId;
                const availableJobs = rowJobs.filter((job) => !takenElsewhere(job.id));
                const rowIdSuffix = `${row.id}-company`;
                const rowJobSuffix = `${row.id}-job`;
                const rowCoordSuffix = `${row.id}-coordinator`;

                return (
                    <div key={row.id} className="flex items-end gap-2">
                        <div className="min-w-0 flex-1 grid w-full min-w-0 grid-cols-1 gap-2 sm:grid-cols-3 sm:items-end sm:gap-3">
                            <div className="min-w-0 w-full">
                                <label className={LB} htmlFor={rowIdSuffix}>
                                    Company name
                                </label>
                                <select
                                    id={rowIdSuffix}
                                    className={SEL}
                                    disabled={disabled || jobsLoading}
                                    value={row.leadId === '' ? '' : String(row.leadId)}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        updateRow(row.id, {
                                            leadId: v === '' ? '' : Number(v),
                                            jobId: '',
                                        });
                                    }}
                                >
                                    <option value="">
                                        {jobsLoading ? 'Loading companies…' : 'Optional — select client'}
                                    </option>
                                    {companyOptions.map((option) => (
                                        <option key={option.id} value={option.id}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="min-w-0 w-full">
                                <label className={LB} htmlFor={rowJobSuffix}>
                                    Job title
                                </label>
                                <select
                                    id={rowJobSuffix}
                                    className={SEL}
                                    disabled={disabled || jobsLoading || row.leadId === ''}
                                    value={row.jobId === '' ? '' : String(row.jobId)}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        const nextId = v === '' ? '' : Number(v);
                                        if (nextId !== '' && takenElsewhere(nextId)) return;
                                        updateRow(row.id, { jobId: nextId });
                                    }}
                                >
                                    <option value="">
                                        {row.leadId === ''
                                            ? 'Select a company first…'
                                            : jobsLoading
                                              ? 'Loading jobs…'
                                              : 'Optional — select job posting'}
                                    </option>
                                    {availableJobs.map((job) => (
                                        <option key={job.id} value={job.id}>
                                            {formatJobOptionLabel(job)}
                                        </option>
                                    ))}
                                </select>
                                {row.leadId !== '' && !jobsLoading && rowJobs.length === 0 && (
                                    <p className="mt-1 text-[11px] text-amber-700">
                                        No job postings for this client — post a job under Jobs first.
                                    </p>
                                )}
                            </div>
                            <div className="min-w-0 w-full">
                                <label className={cn(LB, 'whitespace-nowrap')} htmlFor={rowCoordSuffix}>
                                    Candidate coordinator
                                </label>
                                <select
                                    id={rowCoordSuffix}
                                    className={SEL}
                                    disabled={disabled || coordinatorsLoading || row.jobId === ''}
                                    value={row.coordinatorId === '' || row.coordinatorId == null ? '' : String(row.coordinatorId)}
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        updateRow(row.id, {
                                            coordinatorId: v === '' ? '' : Number(v),
                                        });
                                    }}
                                >
                                    <option value="">
                                        {row.jobId === ''
                                            ? 'Select a job first…'
                                            : coordinatorsLoading
                                              ? 'Loading members…'
                                              : 'Optional — select coordinator'}
                                    </option>
                                    {coordinatorOptions.map((member) => (
                                        <option key={member.id} value={member.id}>
                                            {formatOwnerOptionLabel(member)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        {rows.length > 1 ? (
                            <button
                                type="button"
                                onClick={() => removeRow(row.id)}
                                disabled={disabled}
                                className={cn(
                                    'mb-0.5 shrink-0 rounded-lg p-2 text-gray-400 transition',
                                    'hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40',
                                )}
                                aria-label={`Remove job link ${index + 1}`}
                            >
                                <X className="h-4 w-4" />
                            </button>
                        ) : null}
                    </div>
                );
            })}
            <button
                type="button"
                onClick={addRow}
                disabled={disabled || jobsLoading}
                className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium',
                    'bg-gray-600 text-white transition hover:bg-gray-700 disabled:opacity-50',
                )}
            >
                <Plus className="h-3.5 w-3.5" />
                Add job link
            </button>
            {jobsError ? <p className="text-xs text-red-600">{jobsError}</p> : null}
            {coordinatorsError ? <p className="text-xs text-red-600">{coordinatorsError}</p> : null}
            {error ? <p className="text-xs text-red-600">{error}</p> : null}
        </div>
    );
}
