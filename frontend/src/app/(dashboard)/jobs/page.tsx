'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
    Search,
    ChevronDown,
    ChevronRight,
    Building2,
    Briefcase,
    Users,
    Calendar,
    Plus,
    X,
    FileEdit,
    Check,
    Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { jobsService, Job, CreateJobPayload } from '@/modules/jobs/services/jobsService';
import { JobBestMatchesModal } from '@/modules/jobs/components/JobBestMatchesModal';
import { leadsService } from '@/modules/leads/services/leadsService';
import { getApiError } from '@/lib/apiUtils';
import { cn } from '@/lib/utils';

/** Table header cells — match candidates list (`text-black`, 11px, uppercase) */
const JOB_TH = 'px-4 py-3 text-[11px] font-semibold text-blue-600 uppercase tracking-wider whitespace-nowrap';

const JOB_TYPE_OPTIONS = [
    { value: 'full_time', label: 'Full Time' },
    { value: 'part_time', label: 'Part Time' },
    { value: 'contract', label: 'Contract' },
    { value: 'remote', label: 'Remote' },
];

const JOB_STATUS_OPTIONS = [
    { value: 'open', label: 'Open' },
    { value: 'closed', label: 'Closed' },
    { value: 'on_hold', label: 'On Hold' },
    { value: 'draft', label: 'Draft' },
];

interface LeadOption {
    id: number;
    first_name?: string | null;
    last_name?: string | null;
    company_name?: string | null;
}

const getInitials = (name: string) => {
    const parts = String(name || '').trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
};

function jobTitleGroupKey(job: Job): string {
    return (job.client_job_designation ?? job.industry_designation)?.trim() || 'Untitled role';
}

/** Composite key for job-title groups under a company (unit separator unlikely in names). */
function jobTitleCompositeKey(company: string, title: string): string {
    return `${company}\u001f${title}`;
}

const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatJobType = (type?: string) => {
    if (!type) return '—';
    const opt = JOB_TYPE_OPTIONS.find((o) => o.value === type);
    return opt?.label ?? type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const formatJobStatus = (status?: string) => {
    if (!status) return '—';
    const opt = JOB_STATUS_OPTIONS.find((o) => o.value === status);
    return opt?.label ?? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const formatHiringManager = (job: Job) => {
    const fn = job.lead?.first_name ?? '';
    const ln = job.lead?.last_name ?? '';
    const name = `${fn} ${ln}`.trim();
    return name || '—';
};

const formatSalaryAmount = (value: number | undefined, currency?: string) => {
    if (value == null) return '—';
    const cur = (currency || '').trim();
    const formatted = typeof value === 'number' ? value.toLocaleString() : String(value);
    return cur ? `${cur} ${formatted}` : formatted;
};

/** Min–max years from job posting (matches job detail wording). */
const formatJobExperienceYears = (job: Job) => {
    const min = job.experience_min;
    const max = job.experience_max;
    if (min == null && max == null) return '—';
    if (min != null && max != null) return `${min} – ${max}`;
    if (min != null) return `${min}+`;
    if (max != null) return `Up to ${max}`;
    return '—';
};

type JobsTableGroupBy = 'company' | 'job_title';

type InlineJobField = 'client_job_designation' | 'job_location' | 'job_type' | 'status';

type InlineJobDraft = {
    client_job_designation: string;
    job_location: string;
    job_type: string;
    status: string;
};

function buildInlineJobDraft(job: Job): InlineJobDraft {
    return {
        client_job_designation: job.client_job_designation ?? job.industry_designation ?? '',
        job_location: job.job_location ?? '',
        job_type: job.job_type ?? 'full_time',
        status: job.status ?? 'open',
    };
}

// ─── Post New Job Modal ─────────────────────────────────────────────────────
function PostNewJobModal({
    onClose,
    onSuccess,
    initialData,
}: {
    onClose: () => void;
    onSuccess: (job: Job) => void;
    initialData?: Job | null;
}) {
    const [leads, setLeads] = useState<LeadOption[]>([]);
    const [leadsLoading, setLeadsLoading] = useState(true);
    const [form, setForm] = useState<CreateJobPayload & { lead: number }>({
        lead: initialData?.lead_id ?? 0,
        client_job_id: initialData?.client_job_id ?? undefined,
        client_job_designation: initialData?.client_job_designation ?? '',
        industry_designation: initialData?.industry_designation ?? '',
        salary_min: initialData?.salary_min ?? undefined,
        salary_max: initialData?.salary_max ?? undefined,
        salary_currency: initialData?.salary_currency ?? '',
        experience_min: initialData?.experience_min ?? undefined,
        experience_max: initialData?.experience_max ?? undefined,
        job_location: initialData?.job_location ?? '',
        job_type: initialData?.job_type ?? 'full_time',
        status: initialData?.status ?? 'open',
    });
    const [jdFile, setJdFile] = useState<File | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    useEffect(() => {
        async function loadLeads() {
            setLeadsLoading(true);
            try {
                const res = await leadsService.getLeads();
                const list: LeadOption[] = Array.isArray(res)
                    ? res
                    : res.results ?? [];
                setLeads(list);
            } catch {
                setLeads([]);
            } finally {
                setLeadsLoading(false);
            }
        }
        loadLeads();
    }, []);

    useEffect(() => {
        setForm({
            lead: initialData?.lead_id ?? 0,
            client_job_id: initialData?.client_job_id ?? undefined,
            client_job_designation: initialData?.client_job_designation ?? '',
            industry_designation: initialData?.industry_designation ?? '',
            salary_min: initialData?.salary_min ?? undefined,
            salary_max: initialData?.salary_max ?? undefined,
            salary_currency: initialData?.salary_currency ?? '',
            experience_min: initialData?.experience_min ?? undefined,
            experience_max: initialData?.experience_max ?? undefined,
            job_location: initialData?.job_location ?? '',
            job_type: initialData?.job_type ?? 'full_time',
            status: initialData?.status ?? 'open',
        });
        setErrors({});
    }, [initialData]);

    const upd = (k: keyof typeof form, v: string | number | undefined) => {
        setForm((p) => ({ ...p, [k]: v }));
        setErrors((p) => ({ ...p, [k]: '' }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (!form.lead) errs.lead = 'Please select a client';
        if (Object.keys(errs).length) {
            setErrors(errs);
            return;
        }
        setSubmitting(true);
        try {
            const payload: CreateJobPayload = {
                lead: form.lead,
                client_job_id: form.client_job_id ?? null,
                client_job_designation: form.client_job_designation || undefined,
                industry_designation: form.industry_designation || undefined,
                salary_min: form.salary_min,
                salary_max: form.salary_max,
                salary_currency: form.salary_currency || undefined,
                experience_min: form.experience_min,
                experience_max: form.experience_max,
                job_location: form.job_location || undefined,
                job_type: form.job_type || undefined,
                status: form.status || undefined,
            };
            const saved = initialData?.id
                ? await jobsService.updateJob(initialData.id, payload)
                : await jobsService.createJob(payload);
            onSuccess(saved);
            onClose();
        } catch (err) {
            setErrors({ general: getApiError(err) || `Failed to ${initialData ? 'update' : 'create'} job.` });
        } finally {
            setSubmitting(false);
        }
    };

    const inputCls = 'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500';
    const inputErrCls = 'w-full px-3 py-2.5 text-sm border border-red-400 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-400';
    const labelCls = 'block text-xs font-semibold text-gray-600 mb-1';

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
            onClick={onClose}
        >
            <div
                className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
                    <div>
                        <h2 className="text-lg font-bold text-gray-900">{initialData ? 'Edit Job' : 'Post New Job'}</h2>
                        <p className="text-sm text-gray-400">{initialData ? 'Update the job posting details' : 'Create a new job posting for a client'}</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4 overflow-y-auto flex-1 min-h-0">
                    {errors.general && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">
                            {errors.general}
                        </div>
                    )}

                    <div>
                        <label className={labelCls}>
                            Client <span className="text-red-500">*</span>
                        </label>
                        <p className="text-[11px] text-gray-500 mb-1.5">
                            Select the company and contact. Each option is a lead (client contact) linked to a company.
                        </p>
                        <select
                            value={form.lead || ''}
                            onChange={(e) => upd('lead', Number(e.target.value))}
                            className={errors.lead ? inputErrCls : inputCls}
                            disabled={leadsLoading}
                        >
                            <option value="">{leadsLoading ? 'Loading clients...' : 'Select a client'}</option>
                            {leads.map((l) => {
                                const company = l.company_name || 'Unknown Company';
                                const contact = `${l.first_name || ''} ${l.last_name || ''}`.trim() || 'No name';
                                const display = `${company} — ${contact}`;
                                return (
                                    <option key={l.id} value={l.id}>
                                        {display}
                                    </option>
                                );
                            })}
                        </select>
                        {errors.lead && <p className="text-xs text-red-500 mt-0.5">{errors.lead}</p>}
                    </div>

                    <div>
                        <label className={labelCls}>Job Title (Client)</label>
                        <input
                            type="text"
                            value={form.client_job_designation || ''}
                            onChange={(e) => upd('client_job_designation', e.target.value)}
                            placeholder="e.g. Senior Software Engineer"
                            className={inputCls}
                        />
                        <p className="text-[11px] text-gray-500 mt-0.5">Exact title used by the client</p>
                    </div>

                    <div>
                        <label className={labelCls}>Industry designation</label>
                        <input
                            type="text"
                            value={form.industry_designation || ''}
                            onChange={(e) => upd('industry_designation', e.target.value)}
                            placeholder="e.g. Backend Developer"
                            className={inputCls}
                        />
                        <p className="text-[11px] text-gray-500 mt-0.5">Simplified title for candidates</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Location</label>
                            <input
                                type="text"
                                value={form.job_location || ''}
                                onChange={(e) => upd('job_location', e.target.value)}
                                placeholder="e.g. Remote, Bangalore"
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Job Type</label>
                            <select
                                value={form.job_type || 'full_time'}
                                onChange={(e) => upd('job_type', e.target.value)}
                                className={inputCls}
                            >
                                {JOB_TYPE_OPTIONS.map((o) => (
                                    <option key={o.value} value={o.value}>
                                        {o.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Status</label>
                            <select
                                value={form.status || 'open'}
                                onChange={(e) => upd('status', e.target.value)}
                                className={inputCls}
                            >
                                {JOB_STATUS_OPTIONS.map((o) => (
                                    <option key={o.value} value={o.value}>
                                        {o.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <div>
                            <label className={labelCls}>Salary Min</label>
                            <input
                                type="number"
                                min={0}
                                value={form.salary_min ?? ''}
                                onChange={(e) => upd('salary_min', e.target.value ? Number(e.target.value) : undefined)}
                                placeholder="e.g. 50000"
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Salary Max</label>
                            <input
                                type="number"
                                min={0}
                                value={form.salary_max ?? ''}
                                onChange={(e) => upd('salary_max', e.target.value ? Number(e.target.value) : undefined)}
                                placeholder="e.g. 80000"
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Currency</label>
                            <input
                                type="text"
                                value={form.salary_currency || ''}
                                onChange={(e) => upd('salary_currency', e.target.value)}
                                placeholder="e.g. INR, USD"
                                className={inputCls}
                                maxLength={10}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Experience Min (years)</label>
                            <input
                                type="number"
                                min={0}
                                value={form.experience_min ?? ''}
                                onChange={(e) => upd('experience_min', e.target.value ? Number(e.target.value) : undefined)}
                                placeholder="e.g. 2"
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Experience Max (years)</label>
                            <input
                                type="number"
                                min={0}
                                value={form.experience_max ?? ''}
                                onChange={(e) => upd('experience_max', e.target.value ? Number(e.target.value) : undefined)}
                                placeholder="e.g. 5"
                                className={inputCls}
                            />
                        </div>
                    </div>

                    <div>
                        <label className={labelCls}>Client Job ID</label>
                        <input
                            type="number"
                            min={0}
                            value={form.client_job_id ?? ''}
                            onChange={(e) => upd('client_job_id', e.target.value ? Number(e.target.value) : undefined)}
                            placeholder="Client's internal requisition ID (optional)"
                            className={inputCls}
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-4 border-t border-gray-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-5 py-2 text-sm font-bold text-white bg-[#8000ff] hover:bg-[#7000e6] disabled:opacity-60 rounded-lg transition"
                        >
                            {submitting ? (initialData ? 'Saving...' : 'Creating...') : (initialData ? 'Save Changes' : 'Post Job')}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default function JobsPage() {
    const router = useRouter();
    const [jobs, setJobs] = useState<Job[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [stats, setStats] = useState({ companies: 0, openPositions: 0, totalApplicants: 0, totalJobs: 0 });
    const [isLoading, setIsLoading] = useState(true);
    const [statsLoading, setStatsLoading] = useState(true);
    const [error, setError] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchDebounced, setSearchDebounced] = useState('');
    const [page, setPage] = useState(1);
    const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
    const [expandedCompanies, setExpandedCompanies] = useState<Set<string>>(() => new Set());
    const [expandedJobTitles, setExpandedJobTitles] = useState<Set<string>>(() => new Set());
    const [statusFilter, setStatusFilter] = useState('all');
    const [deptFilter, setDeptFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');
    const [showAddModal, setShowAddModal] = useState(false);
    const [editingJob, setEditingJob] = useState<Job | null>(null);
    const [detailModal, setDetailModal] = useState<'companies' | 'openPositions' | 'applicants' | 'jobs' | null>(null);
    const [searchFocused, setSearchFocused] = useState(false);
    const [inlineEditingCell, setInlineEditingCell] = useState<{ id: number; field: InlineJobField } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<InlineJobDraft | null>(null);
    const [inlineSavingKey, setInlineSavingKey] = useState<string | null>(null);
    const [bestMatchCounts, setBestMatchCounts] = useState<Record<number, number>>({});
    const [bestMatchCountsLoading, setBestMatchCountsLoading] = useState(false);
    const [bestMatchesModalJob, setBestMatchesModalJob] = useState<Job | null>(null);
    const [tableGroupBy, setTableGroupBy] = useState<JobsTableGroupBy>('company');

    // Debounce search input
    useEffect(() => {
        const t = setTimeout(() => setSearchDebounced(searchQuery), 300);
        return () => clearTimeout(t);
    }, [searchQuery]);

    const fetchJobs = useCallback(async () => {
        setIsLoading(true);
        setError('');
        try {
            const res = await jobsService.getJobs({
                search: searchDebounced || undefined,
                page,
                size: 100,
                job_type: typeFilter && typeFilter !== 'all' ? typeFilter : undefined,
                job_location: deptFilter && deptFilter !== 'all' ? deptFilter : undefined,
                status: statusFilter && statusFilter !== 'all' ? statusFilter : undefined,
            });
            const list = res?.results ?? [];
            const count = res?.count ?? 0;
            setJobs(Array.isArray(list) ? list : []);
            setTotalCount(count);
        } catch (err) {
            setError(getApiError(err) || 'Failed to load jobs.');
            setJobs([]);
            setTotalCount(0);
        } finally {
            setIsLoading(false);
        }
    }, [searchDebounced, page, typeFilter, deptFilter, statusFilter]);

    const fetchStats = useCallback(async () => {
        setStatsLoading(true);
        try {
            const s = await jobsService.getStats();
            setStats({
                companies: s?.companies ?? 0,
                openPositions: s?.open_positions ?? 0,
                totalApplicants: s?.total_applicants ?? 0,
                totalJobs: s?.total_jobs ?? 0,
            });
        } catch {
            setStats({ companies: 0, openPositions: 0, totalApplicants: 0, totalJobs: 0 });
        } finally {
            setStatsLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchJobs();
    }, [fetchJobs]);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    useEffect(() => {
        if (!jobs.length || isLoading) {
            setBestMatchCounts({});
            return;
        }
        const ids = [...new Set(jobs.map((j) => j.id))];
        let cancelled = false;
        setBestMatchCountsLoading(true);
        void (async () => {
            try {
                const { counts } = await jobsService.bestMatchCounts(ids);
                if (cancelled) return;
                const next: Record<number, number> = {};
                for (const [key, raw] of Object.entries(counts)) {
                    next[Number(key)] = typeof raw === 'number' ? raw : 0;
                }
                setBestMatchCounts(next);
            } catch {
                if (!cancelled) setBestMatchCounts({});
            } finally {
                if (!cancelled) setBestMatchCountsLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [jobs, isLoading]);

    const toggleCompany = (company: string) => {
        setExpandedCompanies((prev) => {
            const next = new Set(prev);
            if (next.has(company)) {
                next.delete(company);
                const prefix = `${company}\u001f`;
                setExpandedJobTitles((titles) => {
                    const tnext = new Set<string>();
                    for (const k of titles) {
                        if (!k.startsWith(prefix)) tnext.add(k);
                    }
                    return tnext;
                });
            } else {
                next.add(company);
            }
            return next;
        });
    };

    const toggleJobTitleGroup = (company: string, title: string) => {
        const key = jobTitleCompositeKey(company, title);
        setExpandedJobTitles((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const toggleRow = (id: number) => {
        setExpandedRows((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const groupedByCompany = useMemo(
        () =>
            jobs.reduce<Record<string, Job[]>>((acc, job) => {
                const key = job.lead?.company_name ?? `Company ${job.lead_id ?? job.id}`;
                if (!acc[key]) acc[key] = [];
                acc[key].push(job);
                return acc;
            }, {}),
        [jobs],
    );

    const groupedByCompanyAndTitle = useMemo(() => {
        const out: Record<string, Record<string, Job[]>> = {};
        for (const job of jobs) {
            const company = job.lead?.company_name ?? `Company ${job.lead_id ?? job.id}`;
            const title = jobTitleGroupKey(job);
            if (!out[company]) out[company] = {};
            if (!out[company][title]) out[company][title] = [];
            out[company][title].push(job);
        }
        return out;
    }, [jobs]);

    const groupedByJobTitle = useMemo(
        () =>
            jobs.reduce<Record<string, Job[]>>((acc, job) => {
                const key =
                    (job.client_job_designation ?? job.industry_designation)?.trim() || 'Untitled role';
                if (!acc[key]) acc[key] = [];
                acc[key].push(job);
                return acc;
            }, {}),
        [jobs],
    );

    const tableGroupEntries = useMemo(() => {
        const src = tableGroupBy === 'company' ? groupedByCompany : groupedByJobTitle;
        return Object.entries(src).sort(([a], [b]) => a.localeCompare(b));
    }, [tableGroupBy, groupedByCompany, groupedByJobTitle]);

    useEffect(() => {
        setExpandedRows(new Set());
        setExpandedCompanies(new Set());
        setExpandedJobTitles(new Set());
    }, [tableGroupBy]);

    const uniqueLocations = [...new Set(jobs.map((j) => j.job_location).filter(Boolean))] as string[];
    uniqueLocations.sort((a, b) => (a ?? '').localeCompare(b ?? ''));

    const searchSuggestions = (() => {
        const q = (searchQuery || '').trim().toLowerCase();
        if (!q || q.length < 2) return [];
        const seen = new Set<string>();
        const out: string[] = [];
        for (const job of jobs) {
            const company = job.lead?.company_name?.trim();
            if (company && !seen.has(company) && company.toLowerCase().includes(q)) {
                seen.add(company);
                out.push(company);
            }
            const title = job.client_job_designation ?? job.industry_designation;
            if (title && !seen.has(title) && title.toLowerCase().includes(q)) {
                seen.add(title);
                out.push(title);
            }
            const loc = job.job_location?.trim();
            if (loc && !seen.has(loc) && loc.toLowerCase().includes(q)) {
                seen.add(loc);
                out.push(loc);
            }
        }
        return out.slice(0, 8);
    })();

    const expandAll = () => {
        if (tableGroupBy === 'company') {
            const companies = Object.keys(groupedByCompanyAndTitle);
            setExpandedCompanies(new Set(companies));
            const titleKeys = new Set<string>();
            for (const c of companies) {
                for (const t of Object.keys(groupedByCompanyAndTitle[c] ?? {})) {
                    titleKeys.add(jobTitleCompositeKey(c, t));
                }
            }
            setExpandedJobTitles(titleKeys);
        } else {
            const ids = Object.values(groupedByJobTitle).map((groupJobs) => groupJobs[0].id);
            setExpandedRows(new Set(ids));
        }
    };

    const handleStatClick = (key: 'companies' | 'openPositions' | 'applicants' | 'jobs') => {
        if (key === 'applicants') {
            router.push('/candidates');
            return;
        }
        if (key === 'jobs') {
            expandAll();
        }
        setDetailModal(key);
    };

    const statCards: { key: 'companies' | 'openPositions' | 'applicants' | 'jobs'; label: string; value: number; icon: typeof Building2; color: string; bg: string }[] = [
        { key: 'companies', label: 'Companies', value: stats.companies, icon: Building2, color: 'text-blue-600', bg: 'bg-blue-50' },
        { key: 'openPositions', label: 'Open Positions', value: stats.openPositions, icon: Briefcase, color: 'text-green-600', bg: 'bg-green-50' },
        { key: 'applicants', label: 'Total Applicants', value: stats.totalApplicants, icon: Users, color: 'text-purple-600', bg: 'bg-purple-50' },
        { key: 'jobs', label: 'Total Jobs', value: stats.totalJobs, icon: Calendar, color: 'text-amber-600', bg: 'bg-amber-50' },
    ];

    const openJobEditor = (job: Job) => {
        setInlineEditingCell(null);
        setInlineDraft(null);
        setEditingJob(job);
        setShowAddModal(true);
    };

    const startInlineEdit = (job: Job, field: InlineJobField) => {
        setInlineEditingCell({ id: job.id, field });
        setInlineDraft(buildInlineJobDraft(job));
    };

    const cancelInlineEdit = () => {
        setInlineEditingCell(null);
        setInlineDraft(null);
    };

    const updateInlineDraft = (key: InlineJobField, value: string) => {
        setInlineDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    };

    const isEditingCell = (job: Job, field: InlineJobField) =>
        inlineEditingCell?.id === job.id && inlineEditingCell.field === field;

    const isSavingCell = (job: Job, field: InlineJobField) =>
        inlineSavingKey === `${job.id}:${field}`;

    const saveInlineEdit = async (job: Job) => {
        if (!inlineEditingCell || !inlineDraft) return;
        const field = inlineEditingCell.field;
        const key = `${job.id}:${field}`;
        setInlineSavingKey(key);
        try {
            const payload: Partial<CreateJobPayload> = {};
            if (field === 'client_job_designation') payload.client_job_designation = inlineDraft.client_job_designation.trim();
            if (field === 'job_location') payload.job_location = inlineDraft.job_location.trim();
            if (field === 'job_type') payload.job_type = inlineDraft.job_type;
            if (field === 'status') payload.status = inlineDraft.status;
            const updated = await jobsService.updateJob(job.id, payload);
            setJobs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            cancelInlineEdit();
        } catch (err) {
            alert(getApiError(err) || 'Failed to update job.');
        } finally {
            setInlineSavingKey(null);
        }
    };

    const renderInlineControls = (job: Job, field: InlineJobField) => {
        const saving = isSavingCell(job, field);
        return (
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        void saveInlineEdit(job);
                    }}
                    disabled={saving}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60"
                    title="Save"
                >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                </button>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        cancelInlineEdit();
                    }}
                    disabled={saving}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60"
                    title="Cancel"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    };

    const inlineInputCls = 'h-8 w-full min-w-0 max-w-full rounded-lg border border-purple-200 bg-white px-2.5 text-[12px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400';

    const renderJobDataRow = (job: Job, titleCellClassName: string, showCompanyNameInTitleColumn: boolean) => (
        <tr key={job.id} className="border-b border-gray-100 bg-gray-50/30 hover:bg-gray-50/50">
            <td className="px-4 py-2" />
            <td className="px-4 py-2">
                {bestMatchCountsLoading ? (
                    <Loader2
                        className="h-4 w-4 animate-spin text-purple-600"
                        aria-label="Loading best match count"
                    />
                ) : (
                    <button
                        type="button"
                        onClick={() => setBestMatchesModalJob(job)}
                        className="rounded-md px-1.5 py-0.5 text-sm font-semibold tabular-nums text-purple-700 hover:bg-purple-50 hover:underline focus:outline-none focus:ring-2 focus:ring-purple-400"
                        title="Candidates in your pool matching this job (best match)"
                    >
                        {bestMatchCounts[job.id] ?? 0}
                    </button>
                )}
            </td>
            <td
                className={titleCellClassName}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'client_job_designation');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'client_job_designation') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                            type="text"
                            value={inlineDraft.client_job_designation}
                            onChange={(e) => updateInlineDraft('client_job_designation', e.target.value)}
                            className={inlineInputCls}
                            placeholder="Job title"
                        />
                        {renderInlineControls(job, 'client_job_designation')}
                    </div>
                ) : showCompanyNameInTitleColumn ? (
                    <div className="space-y-0.5">
                        <span className="text-sm font-medium text-gray-900 block">{job.lead?.company_name ?? '—'}</span>
                        <span className="text-xs text-gray-500 block">
                            {job.client_job_designation ?? job.industry_designation ?? '—'}
                        </span>
                    </div>
                ) : (
                    <span className="text-sm text-gray-700">
                        {job.client_job_designation ?? job.industry_designation ?? '—'}
                    </span>
                )}
            </td>
            <td className="px-4 py-2 text-sm text-gray-500">—</td>
            <td
                className="px-4 py-2 text-sm text-gray-500"
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'job_location');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'job_location') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                            type="text"
                            value={inlineDraft.job_location}
                            onChange={(e) => updateInlineDraft('job_location', e.target.value)}
                            className={inlineInputCls}
                            placeholder="Location"
                        />
                        {renderInlineControls(job, 'job_location')}
                    </div>
                ) : (
                    job.job_location ?? '—'
                )}
            </td>
            <td className="px-4 py-2 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                {formatSalaryAmount(job.salary_min, job.salary_currency)}
            </td>
            <td className="px-4 py-2 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                {formatSalaryAmount(job.salary_max, job.salary_currency)}
            </td>
            <td className="px-4 py-2 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                {formatJobExperienceYears(job)}
            </td>
            <td
                className="px-4 py-2 text-sm text-gray-500"
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'job_type');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'job_type') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <select
                            value={inlineDraft.job_type}
                            onChange={(e) => updateInlineDraft('job_type', e.target.value)}
                            className={inlineInputCls}
                        >
                            {JOB_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                        {renderInlineControls(job, 'job_type')}
                    </div>
                ) : (
                    formatJobType(job.job_type)
                )}
            </td>
            <td
                className="px-4 py-2 text-sm text-gray-500"
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'status');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'status') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <select
                            value={inlineDraft.status}
                            onChange={(e) => updateInlineDraft('status', e.target.value)}
                            className={inlineInputCls}
                        >
                            {JOB_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                        {renderInlineControls(job, 'status')}
                    </div>
                ) : (
                    formatJobStatus(job.status)
                )}
            </td>
            <td className="px-4 py-2 text-sm text-gray-500">{formatDate(job.created_at)}</td>
            <td className="px-4 py-2 text-sm text-gray-500">{formatHiringManager(job)}</td>
            <td className="px-4 py-2">
                <Button variant="secondary" size="sm" onClick={() => router.push(`/jobs/${job.id}`)}>
                    View
                </Button>
            </td>
            <td className="px-4 py-2 text-right">
                <button
                    type="button"
                    onClick={() => openJobEditor(job)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition"
                    title="Edit job"
                >
                    <FileEdit className="h-4 w-4" />
                </button>
            </td>
        </tr>
    );

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
                        ATS Hiring Workspace - Jobs Management
                    </h1>
                    <p className="mt-1 text-sm text-gray-500">
                        Manage job postings and candidate pipelines
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowAddModal(true)}
                    className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-2xl bg-[#8000ff] text-white font-medium text-sm border-2 border-white shadow-sm hover:bg-[#7000e6] transition-colors focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2 shrink-0 self-end sm:self-auto"
                >
                    <Plus className="h-4 w-4" />
                    Post New Job
                </button>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map(({ key, label, value, icon: Icon, color, bg }) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => handleStatClick(key)}
                        className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 flex items-center gap-4 shadow-sm text-left hover:border-purple-200 hover:shadow-md transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2"
                    >
                        <div className={`p-2.5 rounded-lg ${bg}`}>
                            <Icon className={`h-5 w-5 ${color}`} aria-hidden="true" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-gray-900">
                                {statsLoading ? '—' : value}
                            </p>
                            <p className="text-sm text-gray-500">{label}</p>
                        </div>
                    </button>
                ))}
            </div>

            {/* Actions + Search */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex flex-col sm:flex-row gap-3 sm:flex-1 sm:max-w-2xl">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div
                            className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5"
                            role="group"
                            aria-label="Group jobs table by"
                        >
                            <button
                                type="button"
                                onClick={() => setTableGroupBy('company')}
                                className={cn(
                                    'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                                    tableGroupBy === 'company'
                                        ? 'bg-white text-purple-700 shadow-sm'
                                        : 'text-gray-600 hover:text-gray-900',
                                )}
                            >
                                By company
                            </button>
                            <button
                                type="button"
                                onClick={() => setTableGroupBy('job_title')}
                                className={cn(
                                    'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                                    tableGroupBy === 'job_title'
                                        ? 'bg-white text-purple-700 shadow-sm'
                                        : 'text-gray-600 hover:text-gray-900',
                                )}
                            >
                                By job title
                            </button>
                        </div>
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden="true" />
                        <input
                            type="search"
                            placeholder="Search by company, job title, department, or location...."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onFocus={() => setSearchFocused(true)}
                            onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                            className="block w-full h-10 pl-9 pr-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                            autoComplete="off"
                        />
                        {searchFocused && searchSuggestions.length > 0 && (
                            <ul
                                className="absolute left-0 right-0 top-full mt-1 py-1 bg-white rounded-lg border border-gray-200 shadow-lg z-10 max-h-48 overflow-y-auto"
                                role="listbox"
                            >
                                {searchSuggestions.map((s) => (
                                    <li
                                        key={s}
                                        role="option"
                                        tabIndex={0}
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            setSearchQuery(s);
                                            setSearchFocused(false);
                                        }}
                                        className="px-4 py-2 text-sm text-gray-700 hover:bg-purple-50 cursor-pointer"
                                    >
                                        {s}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                    </div>
                    <div className="flex gap-2">
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="h-10 px-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                        >
                            <option value="all">All Status</option>
                            {JOB_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                        <select
                            value={deptFilter}
                            onChange={(e) => setDeptFilter(e.target.value)}
                            className="h-10 px-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                        >
                            <option value="all">All Locations</option>
                            {uniqueLocations.map((loc) => (
                                <option key={loc} value={loc}>
                                    {loc}
                                </option>
                            ))}
                        </select>
                        <select
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value)}
                            className="h-10 px-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                        >
                            <option value="all">All Types</option>
                            {JOB_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Error */}
            {error && (
                <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">
                    {error}
                </div>
            )}

            {/* Table */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px]">
                        <thead className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                            <tr className="border-b border-gray-100">
                                <th className="w-10 px-4 py-3" />
                                <th className={cn('text-left', JOB_TH)}>Best matches</th>
                                <th className={cn('text-left', JOB_TH)}>Company / Job Title</th>
                                <th className={cn('text-left', JOB_TH)}>Department</th>
                                <th className={cn('text-left', JOB_TH)}>Location</th>
                                <th className={cn('text-left', JOB_TH)}>Salary min</th>
                                <th className={cn('text-left', JOB_TH)}>Salary max</th>
                                <th className={cn('text-left', JOB_TH)}>Years exp.</th>
                                <th className={cn('text-left', JOB_TH)}>Type</th>
                                <th className={cn('text-left', JOB_TH)}>Status</th>
                                <th className={cn('text-left', JOB_TH)}>Date Posted</th>
                                <th className={cn('text-left', JOB_TH)}>Hiring Manager</th>
                                <th className={cn('text-left', JOB_TH)}>Applicants</th>
                                <th className={cn('text-right', JOB_TH)}>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {isLoading ? (
                                <tr>
                                    <td colSpan={14} className="px-4 py-12 text-center text-sm text-gray-500">
                                        Loading jobs...
                                    </td>
                                </tr>
                            ) : tableGroupEntries.length === 0 ? (
                                <tr>
                                    <td colSpan={14} className="px-4 py-12 text-center text-sm text-gray-500">
                                        No jobs found.
                                    </td>
                                </tr>
                            ) : tableGroupBy === 'company' ? (
                                tableGroupEntries.map(([companyName, companyJobs]) => {
                                    const firstJob = companyJobs[0];
                                    const isCompanyExpanded = expandedCompanies.has(companyName);
                                    const openingsCount = companyJobs.length;
                                    const titleEntries = Object.entries(
                                        groupedByCompanyAndTitle[companyName] ?? {},
                                    ).sort(([a], [b]) => a.localeCompare(b));

                                    return (
                                        <React.Fragment key={`company-${companyName}`}>
                                            <tr className="border-b border-gray-100 hover:bg-gray-50/50 transition-colors">
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCompany(companyName)}
                                                        className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                                        aria-label={isCompanyExpanded ? 'Collapse' : 'Expand'}
                                                    >
                                                        {isCompanyExpanded ? (
                                                            <ChevronDown className="h-4 w-4" />
                                                        ) : (
                                                            <ChevronRight className="h-4 w-4" />
                                                        )}
                                                    </button>
                                                </td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCompany(companyName)}
                                                        className="flex items-center gap-3 w-full text-left hover:opacity-80 transition-opacity cursor-pointer"
                                                    >
                                                        <div className="h-9 w-9 rounded-full bg-purple-100 flex items-center justify-center text-purple-700 font-bold text-sm shrink-0">
                                                            {getInitials(companyName)}
                                                        </div>
                                                        <div>
                                                            <span className="font-medium text-gray-900 block">{companyName}</span>
                                                            <span className="text-xs text-gray-500">
                                                                {openingsCount} opening{openingsCount !== 1 ? 's' : ''}
                                                            </span>
                                                        </div>
                                                    </button>
                                                </td>
                                                <td className="px-4 py-3 text-sm text-gray-500">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{firstJob.job_location ?? '—'}</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobType(firstJob.job_type)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobStatus(firstJob.status)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatDate(firstJob.created_at)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatHiringManager(firstJob)}</td>
                                                <td className="px-4 py-3">
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        onClick={() => toggleCompany(companyName)}
                                                    >
                                                        {openingsCount} Openings
                                                    </Button>
                                                </td>
                                                <td className="px-4 py-3 text-right text-sm text-gray-400">—</td>
                                            </tr>
                                            {isCompanyExpanded &&
                                                titleEntries.map(([title, titleJobs]) => {
                                                    const ctKey = jobTitleCompositeKey(companyName, title);
                                                    const isTitleExpanded = expandedJobTitles.has(ctKey);
                                                    const tf = titleJobs[0];
                                                    const tc = titleJobs.length;
                                                    return (
                                                        <React.Fragment key={ctKey}>
                                                            <tr className="border-b border-gray-100 bg-gray-50/40 hover:bg-gray-50/60 transition-colors">
                                                                <td className="px-4 py-2.5 pl-6">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleJobTitleGroup(companyName, title)}
                                                                        className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                                                        aria-label={isTitleExpanded ? 'Collapse' : 'Expand'}
                                                                    >
                                                                        {isTitleExpanded ? (
                                                                            <ChevronDown className="h-4 w-4" />
                                                                        ) : (
                                                                            <ChevronRight className="h-4 w-4" />
                                                                        )}
                                                                    </button>
                                                                </td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-400">—</td>
                                                                <td className="px-4 py-2.5 pl-6">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleJobTitleGroup(companyName, title)}
                                                                        className="text-left w-full hover:opacity-80 transition-opacity"
                                                                    >
                                                                        <span className="text-sm font-medium text-gray-800">
                                                                            {title}{' '}
                                                                            <span className="font-normal text-gray-500">
                                                                                ({tc} opening{tc !== 1 ? 's' : ''})
                                                                            </span>
                                                                        </span>
                                                                    </button>
                                                                </td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-500">—</td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-500">{tf.job_location ?? '—'}</td>
                                                                <td className="px-4 py-2.5 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                                                                    {formatSalaryAmount(tf.salary_min, tf.salary_currency)}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                                                                    {formatSalaryAmount(tf.salary_max, tf.salary_currency)}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                                                                    {formatJobExperienceYears(tf)}
                                                                </td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-500">{formatJobType(tf.job_type)}</td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-500">{formatJobStatus(tf.status)}</td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-500">{formatDate(tf.created_at)}</td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-500">{formatHiringManager(tf)}</td>
                                                                <td className="px-4 py-2.5 text-sm text-gray-400">—</td>
                                                                <td className="px-4 py-2.5 text-right text-sm text-gray-400">—</td>
                                                            </tr>
                                                            {isTitleExpanded &&
                                                                titleJobs.map((job) =>
                                                                    renderJobDataRow(job, 'px-4 py-2 pl-10', false),
                                                                )}
                                                        </React.Fragment>
                                                    );
                                                })}
                                        </React.Fragment>
                                    );
                                })
                            ) : (
                                tableGroupEntries.map(([groupKey, groupJobs]) => {
                                    const firstJob = groupJobs[0];
                                    const jobId = firstJob.id;
                                    const isExpanded = expandedRows.has(jobId);
                                    const openingsCount = groupJobs.length;

                                    return (
                                        <React.Fragment key={`job_title-${groupKey}`}>
                                            <tr className="border-b border-gray-100 hover:bg-gray-50/50 transition-colors">
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleRow(jobId)}
                                                        className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                                        aria-label={isExpanded ? 'Collapse' : 'Expand'}
                                                    >
                                                        {isExpanded ? (
                                                            <ChevronDown className="h-4 w-4" />
                                                        ) : (
                                                            <ChevronRight className="h-4 w-4" />
                                                        )}
                                                    </button>
                                                </td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleRow(jobId)}
                                                        className="flex items-center gap-3 w-full text-left hover:opacity-80 transition-opacity cursor-pointer"
                                                    >
                                                        <div className="h-9 w-9 rounded-full bg-purple-100 flex items-center justify-center text-purple-700 font-bold text-sm shrink-0">
                                                            {getInitials(groupKey)}
                                                        </div>
                                                        <div>
                                                            <span className="font-medium text-gray-900 block">{groupKey}</span>
                                                            <span className="text-xs text-gray-500">
                                                                {openingsCount} opening{openingsCount !== 1 ? 's' : ''}
                                                            </span>
                                                        </div>
                                                    </button>
                                                </td>
                                                <td className="px-4 py-3 text-sm text-gray-500">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{firstJob.job_location ?? '—'}</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobType(firstJob.job_type)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobStatus(firstJob.status)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatDate(firstJob.created_at)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatHiringManager(firstJob)}</td>
                                                <td className="px-4 py-3">
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        onClick={() => toggleRow(jobId)}
                                                    >
                                                        {openingsCount} Openings
                                                    </Button>
                                                </td>
                                                <td className="px-4 py-3 text-right text-sm text-gray-400">—</td>
                                            </tr>
                                            {isExpanded &&
                                                groupJobs.map((job) =>
                                                    renderJobDataRow(job, 'px-4 py-2 pl-12', true),
                                                )}
                                        </React.Fragment>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {showAddModal && (
                <PostNewJobModal
                    initialData={editingJob}
                    onClose={() => {
                        setShowAddModal(false);
                        setEditingJob(null);
                    }}
                    onSuccess={(savedJob) => {
                        setJobs((prev) => {
                            const exists = prev.some((item) => item.id === savedJob.id);
                            return exists
                                ? prev.map((item) => (item.id === savedJob.id ? savedJob : item))
                                : [savedJob, ...prev];
                        });
                        fetchJobs();
                        fetchStats();
                    }}
                />
            )}

            {/* Stats Detail Modal */}
            {detailModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
                    <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[80vh] flex flex-col">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                            <h2 className="text-lg font-semibold text-gray-900">
                                {detailModal === 'companies' && 'Companies'}
                                {detailModal === 'openPositions' && 'Open Positions'}
                                {detailModal === 'jobs' && 'All Jobs'}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setDetailModal(null)}
                                className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                aria-label="Close"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <div className="overflow-y-auto flex-1 px-6 py-4">
                            {detailModal === 'companies' && (
                                <ul className="space-y-3">
                                    {Object.entries(groupedByCompany).map(([companyName, companyJobs]) => (
                                        <li
                                            key={companyName}
                                            className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0"
                                        >
                                            <span className="font-medium text-gray-900">{companyName}</span>
                                            <span className="text-sm text-gray-500">{companyJobs.length} job{companyJobs.length !== 1 ? 's' : ''}</span>
                                        </li>
                                    ))}
                                    {Object.keys(groupedByCompany).length === 0 && (
                                        <p className="text-sm text-gray-500 py-4">No companies yet.</p>
                                    )}
                                </ul>
                            )}
                            {(detailModal === 'openPositions' || detailModal === 'jobs') && (
                                <ul className="space-y-3">
                                    {jobs.map((job) => (
                                        <li
                                            key={job.id}
                                            className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0"
                                        >
                                            <div>
                                                <span className="font-medium text-gray-900 block">
                                                    {job.client_job_designation ?? job.industry_designation ?? 'Untitled'}
                                                </span>
                                                <span className="text-xs text-gray-500">
                                                    {job.lead?.company_name ?? '—'} · {job.job_location ?? '—'}
                                                </span>
                                            </div>
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    router.push(`/jobs/${job.id}`);
                                                    setDetailModal(null);
                                                }}
                                            >
                                                View
                                            </Button>
                                        </li>
                                    ))}
                                    {jobs.length === 0 && (
                                        <p className="text-sm text-gray-500 py-4">No jobs yet.</p>
                                    )}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <JobBestMatchesModal
                key={bestMatchesModalJob?.id ?? 'closed'}
                job={bestMatchesModalJob}
                open={bestMatchesModalJob !== null}
                onClose={() => setBestMatchesModalJob(null)}
            />
        </div>
    );
}
