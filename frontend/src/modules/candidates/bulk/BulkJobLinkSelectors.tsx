'use client';

import { useId } from 'react';

import { cn } from '@/lib/utils';
import type { Job } from '@/modules/jobs/services/jobsService';

export function deriveDistinctLeads(jobs: Job[]): { id: number; label: string }[] {
    const map = new Map<number, string>();
    for (const j of jobs) {
        const lid = j.lead_id ?? j.lead?.id;
        if (lid === undefined || lid === null) continue;
        const id = Number(lid);
        if (Number.isNaN(id)) continue;
        const label = j.lead?.company_name?.trim() || `Client #${id}`;
        if (!map.has(id)) map.set(id, label);
    }
    return [...map.entries()]
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

function leadKey(j: Job): number | null {
    const raw = j.lead_id ?? j.lead?.id;
    if (raw === undefined || raw === null) return null;
    const n = Number(raw);
    return Number.isNaN(n) ? null : n;
}

export function jobsForLead(jobs: Job[], leadId: number | ''): Job[] {
    if (leadId === '') return [];
    return jobs.filter((j) => leadKey(j) === leadId);
}

export function formatJobTitle(j: Job): string {
    const t = (j.client_job_designation || j.industry_designation || '').trim();
    return t || `Job #${j.id}`;
}

const SEL =
    'block w-full min-w-0 max-w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-md bg-gray-50 text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-500 box-border appearance-auto';
const LB = 'block text-[11px] font-semibold text-gray-600 mb-0.5';

export type JobLinkLeadOption = { id: number; label: string };

type Props = {
    jobs: Job[];
    /** When set, company dropdown uses this list instead of deriving from jobs (faster on server). */
    leads?: JobLinkLeadOption[];
    leadId: number | '';
    jobDescriptionId: number | '';
    onLeadChange: (id: number | '') => void;
    onJobChange: (id: number | '') => void;
    disabled?: boolean;
    /** Passed for future styling tweaks; layout is always overlap-safe grid */
    compact?: boolean;
};

export function BulkJobLinkSelectors({
    jobs,
    leads: leadsProp,
    leadId,
    jobDescriptionId,
    onLeadChange,
    onJobChange,
    disabled,
    compact,
}: Props) {
    const idBase = useId();
    const companyId = `${idBase}-company`;
    const jobId = `${idBase}-job`;

    const companyOptions = leadsProp !== undefined ? leadsProp : deriveDistinctLeads(jobs);
    const jobOpts = jobsForLead(jobs, leadId);
    const jobSelectDisabled = disabled || leadId === '';

    return (
        <div
            className={cn(
                'grid w-full min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 sm:items-end sm:gap-3',
                compact && 'sm:gap-2',
            )}
        >
            <div className="min-w-0 w-full">
                <label className={LB} htmlFor={companyId}>
                    Company name
                </label>
                <select
                    id={companyId}
                    className={SEL}
                    disabled={disabled}
                    value={leadId === '' ? '' : String(leadId)}
                    onChange={(e) => {
                        const v = e.target.value;
                        onLeadChange(v === '' ? '' : Number(v));
                        onJobChange('');
                    }}
                >
                    <option value="">Optional — select client</option>
                    {companyOptions.map((l) => (
                        <option key={l.id} value={l.id}>
                            {l.label}
                        </option>
                    ))}
                </select>
            </div>
            <div className="min-w-0 w-full">
                <label className={LB} htmlFor={jobId}>
                    Job title
                </label>
                <select
                    id={jobId}
                    className={SEL}
                    disabled={jobSelectDisabled}
                    value={jobDescriptionId === '' ? '' : String(jobDescriptionId)}
                    onChange={(e) => {
                        const v = e.target.value;
                        onJobChange(v === '' ? '' : Number(v));
                    }}
                >
                    <option value="">
                        {leadId === '' ? 'Select a company first…' : 'Optional — select job posting'}
                    </option>
                    {jobOpts.map((j) => (
                        <option key={j.id} value={j.id}>
                            {formatJobTitle(j)}
                        </option>
                    ))}
                </select>
                {leadId !== '' && jobOpts.length === 0 && !disabled && jobs.length > 0 && (
                    <p className="mt-1 text-[11px] text-amber-700">
                        No job postings loaded for this client. Check jobs are visible to your account / company scope.
                    </p>
                )}
            </div>
        </div>
    );
}
