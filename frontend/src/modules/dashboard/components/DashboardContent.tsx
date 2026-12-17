'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
    ArrowRight,
    Briefcase,
    BriefcaseBusiness,
    Building2,
    Mail,
    RefreshCw,
    Target,
    UserCheck,
    Users,
} from 'lucide-react';
import { leadsService, type LeadListItem } from '@/modules/leads/services/leadsService';
import { candidateService, type Candidate, type CandidatesListPayload } from '@/modules/candidates/services/candidateService';
import { jobsService, type Job, type JobsStatsResponse } from '@/modules/jobs/services/jobsService';
import { statusConfigForApiValue } from '@/modules/candidates/candidateStatus';
import { getApiError } from '@/lib/apiUtils';
import { cn } from '@/lib/utils';
import { TABLE_HEADER_BG_CLASS, TABLE_HEADER_BORDER_CLASS } from '@/shared/table/tableStyles';

type PipelineStageRow = {
    key: string;
    label: string;
    count: number;
    dot: string;
    bar: string;
    step: string;
};

type ClientBreakdown = {
    active: number;
    new: number;
    contacted: number;
    dormant: number;
};

interface DashboardStats {
    total_leads: number;
    total_candidates: number;
    total_jobs: number;
    open_positions: number;
    companies: number;
    total_applicants: number;
    conversion_rate: number;
}

const PIPELINE_STAGES: { key: string; label: string; dot: string; bar: string; step: string }[] = [
    { key: 'new', label: 'New', dot: 'bg-slate-400', bar: 'bg-slate-400', step: '01' },
    { key: 'screening', label: 'Screening', dot: 'bg-amber-500', bar: 'bg-amber-500', step: '02' },
    { key: 'shortlisted', label: 'Shortlisted', dot: 'bg-teal-600', bar: 'bg-teal-600', step: '03' },
    { key: 'interview_l1', label: 'Interview L1', dot: 'bg-indigo-500', bar: 'bg-indigo-500', step: '04' },
    { key: 'offer', label: 'Offer', dot: 'bg-sky-600', bar: 'bg-sky-600', step: '05' },
    { key: 'hired', label: 'Hired', dot: 'bg-emerald-600', bar: 'bg-emerald-600', step: '06' },
];

const QUICK_LINKS = [
    { href: '/candidates', label: 'Candidates', desc: 'Talent pool & CVs', icon: Users },
    { href: '/jobs', label: 'Jobs', desc: 'Open requisitions', icon: Briefcase },
    { href: '/job-benchpool', label: 'Benchpool', desc: 'Active matching', icon: BriefcaseBusiness },
    { href: '/bulk-email', label: 'Bulk Email', desc: 'Candidate outreach', icon: Mail },
] as const;

function extractCandidatesPayload(payload: CandidatesListPayload): { count: number; results: Candidate[] } {
    if (Array.isArray(payload)) {
        return { count: payload.length, results: payload };
    }
    const results = Array.isArray(payload?.results) ? payload.results : [];
    const count = typeof payload?.count === 'number' ? payload.count : results.length;
    return { count, results };
}

function getInitials(name?: string | null): string {
    const clean = (name || '').trim();
    if (!clean) return '?';
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return clean.slice(0, 2).toUpperCase();
}

function clientStatusBadgeClass(status?: string | null): string {
    const s = (status || '').toLowerCase();
    if (s === 'active') return 'bg-[var(--success-soft)] text-[var(--success)]';
    if (s === 'new' || s === 'contacted') return 'bg-[var(--info-soft)] text-[var(--info)]';
    if (s === 'blocked') return 'bg-[var(--danger-soft)] text-[var(--danger)]';
    return 'bg-[var(--surface-muted)] text-[var(--text-muted)]';
}

export function DashboardContent() {
    const [stats, setStats] = useState<DashboardStats | null>(null);
    const [recentLeads, setRecentLeads] = useState<LeadListItem[]>([]);
    const [recentCandidates, setRecentCandidates] = useState<Candidate[]>([]);
    const [recentJobs, setRecentJobs] = useState<Job[]>([]);
    const [pipelineStages, setPipelineStages] = useState<PipelineStageRow[]>([]);
    const [clientBreakdown, setClientBreakdown] = useState<ClientBreakdown>({
        active: 0,
        new: 0,
        contacted: 0,
        dormant: 0,
    });
    const [lastUpdated, setLastUpdated] = useState<string>('');
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState('');

    const fetchOverview = useCallback(async (manual = false) => {
        if (manual) setIsRefreshing(true);
        else setIsLoading(true);
        setError('');

        try {
            const [leadsData, candidatesPayload, jobsData] = await Promise.all([
                leadsService.getLeadsList({ page: 1, size: 6 }),
                candidateService.getCandidates({ page: 1 }),
                jobsService.getJobs({ page: 1, size: 6 }),
            ]);

            const totalLeads = leadsData.count;
            const parsedCandidates = extractCandidatesPayload(candidatesPayload);
            const totalCandidates = parsedCandidates.count;

            const jobsList = Array.isArray(jobsData)
                ? (jobsData as Job[])
                : Array.isArray(jobsData?.results)
                    ? jobsData.results
                    : [];
            const totalJobs = Array.isArray(jobsData)
                ? jobsData.length
                : typeof jobsData?.count === 'number'
                    ? jobsData.count
                    : jobsList.length;

            setRecentLeads((leadsData.results ?? []).slice(0, 6));
            setRecentCandidates(parsedCandidates.results.slice(0, 5));
            setRecentJobs(jobsList.slice(0, 5));

            let jobsStats: JobsStatsResponse | null = null;
            try {
                jobsStats = await jobsService.getStats({ includeApplicants: true });
            } catch {
                jobsStats = null;
            }

            const conversionRate = totalLeads > 0 ? Math.round((totalCandidates / totalLeads) * 100) : 0;

            setStats({
                total_leads: totalLeads,
                total_candidates: totalCandidates,
                total_jobs: jobsStats?.total_jobs ?? totalJobs,
                open_positions: jobsStats?.open_positions ?? jobsList.filter((j) => (j.status || '').toLowerCase() === 'open').length,
                companies: jobsStats?.companies ?? 0,
                total_applicants: jobsStats?.total_applicants ?? 0,
                conversion_rate: conversionRate,
            });

            // Sequential secondary breakdown requests keep auth refresh path safe.
            const stageResults: PipelineStageRow[] = [];
            for (const stage of PIPELINE_STAGES) {
                try {
                    const res = await candidateService.getCandidates({ status: stage.key, page: 1 });
                    const { count } = extractCandidatesPayload(res);
                    stageResults.push({ ...stage, count });
                } catch {
                    stageResults.push({ ...stage, count: 0 });
                }
            }
            setPipelineStages(stageResults);

            try {
                const [active, newCount, contacted, dormant] = [
                    await leadsService.getLeadCount({ status: 'active' }),
                    await leadsService.getLeadCount({ status: 'new' }),
                    await leadsService.getLeadCount({ status: 'contacted' }),
                    await leadsService.getLeadCount({ status: 'dormant' }),
                ];
                setClientBreakdown({ active, new: newCount, contacted, dormant });
            } catch {
                // Keep defaults if status filtering is unavailable
            }

            setLastUpdated(
                new Date().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                }),
            );
        } catch (err) {
            setError(getApiError(err) || 'Failed to load dashboard data.');
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        void fetchOverview(false);
    }, [fetchOverview]);

    const pipelineStageTotal = pipelineStages.reduce((sum, s) => sum + s.count, 0);
    const maxStageCount = Math.max(1, ...pipelineStages.map((s) => s.count));

    return (
        <div className="space-y-5">
            {/* Header & Quick Actions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border-subtle)] pb-4">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-[var(--text-strong)]">
                        Recruitment Overview
                    </h1>
                    <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)]">
                        Live pipeline summary across clients, candidates, and requisitions
                        {lastUpdated ? ` · Updated ${lastUpdated}` : ''}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => void fetchOverview(true)}
                        disabled={isLoading || isRefreshing}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text)] transition hover:bg-[var(--surface-muted)] active:scale-[0.985] disabled:opacity-50"
                    >
                        <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin text-[var(--accent)]')} />
                        Refresh
                    </button>
                    <Link
                        href="/candidates"
                        className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text)] transition hover:bg-[var(--surface-muted)] active:scale-[0.985]"
                    >
                        <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                        View Candidates
                    </Link>
                    <Link
                        href="/jobs"
                        className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--text-inverse)] transition hover:bg-[var(--accent-hover)] active:scale-[0.985]"
                    >
                        <Briefcase className="h-3.5 w-3.5" />
                        Manage Jobs
                    </Link>
                </div>
            </div>

            {error && (
                <div className="p-3 rounded-[var(--radius-md)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] text-xs font-medium text-[var(--danger)]">
                    {error}
                </div>
            )}

            {/* 4 Executive KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <Link
                    href="/clients"
                    className="motion-card stagger-1 group rounded-[var(--radius-md)] border border-[var(--border)] border-t-2 border-t-[var(--accent)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] block"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Total Clients
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-soft)] text-[var(--accent)]">
                            <Target className="h-3.5 w-3.5" />
                        </span>
                    </div>
                    <p className="mt-2.5 text-2xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                        {stats ? stats.total_leads.toLocaleString() : isLoading ? '—' : 0}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>
                            {clientBreakdown.active} active · {clientBreakdown.new} new
                        </span>
                        <ArrowRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                    </div>
                </Link>

                <Link
                    href="/candidates"
                    className="motion-card stagger-2 group rounded-[var(--radius-md)] border border-[var(--border)] border-t-2 border-t-emerald-600 bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] block"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Candidate Pool
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <Users className="h-3.5 w-3.5" />
                        </span>
                    </div>
                    <p className="mt-2.5 text-2xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                        {stats ? stats.total_candidates.toLocaleString() : isLoading ? '—' : 0}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>
                            {pipelineStageTotal > 0 ? `${pipelineStageTotal} tracked in active stages` : 'All talent profiles'}
                        </span>
                        <ArrowRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                    </div>
                </Link>

                <Link
                    href="/jobs"
                    className="motion-card stagger-3 group rounded-[var(--radius-md)] border border-[var(--border)] border-t-2 border-t-sky-600 bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] block"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Open Requisitions
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                            <Briefcase className="h-3.5 w-3.5" />
                        </span>
                    </div>
                    <p className="mt-2.5 text-2xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                        {stats ? stats.open_positions.toLocaleString() : isLoading ? '—' : 0}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>
                            {stats ? `${stats.total_jobs} total · ${stats.companies} companies` : 'Active roles'}
                        </span>
                        <ArrowRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-sky-600" />
                    </div>
                </Link>

                <Link
                    href="/job-benchpool"
                    className="motion-card stagger-4 group rounded-[var(--radius-md)] border border-[var(--border)] border-t-2 border-t-amber-600 bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] block"
                >
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Job Applicants
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            <UserCheck className="h-3.5 w-3.5" />
                        </span>
                    </div>
                    <p className="mt-2.5 text-2xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                        {stats ? stats.total_applicants.toLocaleString() : isLoading ? '—' : 0}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>
                            {stats ? `${stats.conversion_rate}% candidate/client ratio` : 'Pipeline submissions'}
                        </span>
                        <ArrowRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-amber-600" />
                    </div>
                </Link>
            </div>

            {/* Middle Row: Candidate Stage Pipeline + Client Health & Quick Launch */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                {/* Candidate Stage Distribution (7 cols) */}
                <div className="xl:col-span-7 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 shadow-[var(--shadow-sm)] flex flex-col justify-between">
                    <div>
                        <div className="flex flex-wrap items-start justify-between gap-2 pb-3.5 border-b border-[var(--border-subtle)]">
                            <div>
                                <div className="flex items-center gap-2.5">
                                    <h2 className="text-sm font-semibold text-[var(--text-strong)]">
                                        Candidate Pipeline Stages
                                    </h2>
                                    <span className="inline-flex items-center rounded-[var(--radius-full)] border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                                        {isLoading ? '—' : `${pipelineStageTotal.toLocaleString()} in funnel`}
                                    </span>
                                </div>
                                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                    Live stage progression across your recruitment funnel
                                </p>
                            </div>
                            <Link
                                href="/candidates"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                            >
                                Explore pool <ArrowRight className="h-3 w-3" />
                            </Link>
                        </div>

                        {/* Unified Multi-Segment Proportional Funnel Bar */}
                        <div className="mt-4">
                            <div
                                className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--surface-muted)] border border-[var(--border-subtle)] p-0.5 gap-0.5"
                                role="img"
                                aria-label="Candidate pipeline stage proportions"
                            >
                                {(pipelineStages.length > 0
                                    ? pipelineStages
                                    : PIPELINE_STAGES.map((s) => ({ ...s, count: 0 }))
                                ).map((stage) => {
                                    const widthPct =
                                        pipelineStageTotal > 0 && stage.count > 0
                                            ? Math.max(2.5, (stage.count / pipelineStageTotal) * 100)
                                            : 0;
                                    if (widthPct === 0) return null;
                                    return (
                                        <div
                                            key={stage.key}
                                            title={`${stage.label}: ${stage.count.toLocaleString()}`}
                                            className={cn(
                                                'h-full rounded-full transition-all duration-500 ease-out',
                                                stage.bar,
                                            )}
                                            style={{ width: `${widthPct}%` }}
                                        />
                                    );
                                })}
                            </div>
                        </div>

                        {/* 2-Column Stage Matrix */}
                        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {(pipelineStages.length > 0
                                ? pipelineStages
                                : PIPELINE_STAGES.map((s) => ({ ...s, count: 0 }))
                            ).map((stage) => {
                                const sharePct =
                                    stats && stats.total_candidates > 0
                                        ? Math.round((stage.count / stats.total_candidates) * 100)
                                        : 0;
                                const relWidth =
                                    stage.count > 0 ? Math.max(6, Math.round((stage.count / maxStageCount) * 100)) : 0;

                                return (
                                    <Link
                                        key={stage.key}
                                        href={`/candidates?status=${encodeURIComponent(stage.key)}`}
                                        className="group relative flex flex-col justify-between rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-muted)]/45 p-3 transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface)] hover:shadow-[var(--shadow-sm)]"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="font-mono text-[10px] font-semibold text-[var(--text-subtle)]">
                                                    {stage.step}
                                                </span>
                                                <span className={cn('h-2 w-2 rounded-full shrink-0', stage.dot)} />
                                                <span className="text-xs font-semibold text-[var(--text-strong)] truncate">
                                                    {stage.label}
                                                </span>
                                            </div>
                                            <ArrowRight className="h-3 w-3 text-[var(--text-subtle)] opacity-0 -translate-x-1 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-[var(--accent)] shrink-0" />
                                        </div>

                                        <div className="mt-2.5 flex items-baseline justify-between gap-2">
                                            <span className="text-lg font-bold text-[var(--text-strong)] tabular-nums leading-none">
                                                {isLoading ? '—' : stage.count.toLocaleString()}
                                            </span>
                                            <span className="rounded-[var(--radius-xs)] bg-[var(--surface)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                                                {sharePct}%
                                            </span>
                                        </div>

                                        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                                            <div
                                                className={cn(
                                                    'h-full rounded-full transition-all duration-500 ease-out',
                                                    stage.bar,
                                                )}
                                                style={{ width: `${relWidth}%` }}
                                            />
                                        </div>
                                    </Link>
                                );
                            })}
                        </div>
                    </div>

                    {/* Funnel Summary Footer */}
                    <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
                        <span>
                            Advancing (Shortlisted + Interview):{' '}
                            <strong className="font-semibold text-[var(--text-strong)] tabular-nums">
                                {isLoading
                                    ? '—'
                                    : pipelineStages
                                          .filter((s) => s.key === 'shortlisted' || s.key === 'interview_l1')
                                          .reduce((sum, s) => sum + s.count, 0)
                                          .toLocaleString()}
                            </strong>
                        </span>
                        <span>
                            Closing (Offer + Hired):{' '}
                            <strong className="font-semibold text-[var(--success)] tabular-nums">
                                {isLoading
                                    ? '—'
                                    : pipelineStages
                                          .filter((s) => s.key === 'offer' || s.key === 'hired')
                                          .reduce((sum, s) => sum + s.count, 0)
                                          .toLocaleString()}
                            </strong>
                        </span>
                    </div>
                </div>

                {/* Client Pipeline & Workspace Shortcuts (5 cols) */}
                <div className="xl:col-span-5 flex flex-col gap-4">
                    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 shadow-[var(--shadow-sm)]">
                        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
                            <div>
                                <h2 className="text-sm font-semibold text-[var(--text-strong)]">
                                    Client Pipeline Breakdown
                                </h2>
                                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                    Account status across your CRM
                                </p>
                            </div>
                            <Building2 className="h-4 w-4 text-[var(--text-subtle)]" />
                        </div>

                        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                            {[
                                { label: 'Active Accounts', value: clientBreakdown.active, tone: 'text-[var(--success)] bg-[var(--success-soft)]' },
                                { label: 'New Contacts', value: clientBreakdown.new, tone: 'text-[var(--info)] bg-[var(--info-soft)]' },
                                { label: 'Contacted', value: clientBreakdown.contacted, tone: 'text-[var(--accent-strong)] bg-[var(--accent-soft)]' },
                                { label: 'Dormant', value: clientBreakdown.dormant, tone: 'text-[var(--text-muted)] bg-[var(--surface-muted)]' },
                            ].map((item) => (
                                <Link
                                    key={item.label}
                                    href="/clients"
                                    className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-muted)]/60 p-3 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
                                >
                                    <span className="text-[11px] font-medium text-[var(--text-muted)] block truncate">
                                        {item.label}
                                    </span>
                                    <div className="mt-1.5 flex items-center justify-between">
                                        <span className="text-lg font-bold text-[var(--text-strong)] tabular-nums">
                                            {isLoading ? '—' : item.value.toLocaleString()}
                                        </span>
                                        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', item.tone)}>
                                            CRM
                                        </span>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </div>

                    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 shadow-[var(--shadow-sm)]">
                        <h2 className="text-sm font-semibold text-[var(--text-strong)] mb-3">
                            Workspace Shortcuts
                        </h2>
                        <div className="grid grid-cols-2 gap-2">
                            {QUICK_LINKS.map((item) => {
                                const Icon = item.icon;
                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        className="group flex items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-muted)]/50 p-2.5 transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/50 active:scale-[0.985]"
                                    >
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border-subtle)] text-[var(--accent)]">
                                            <Icon className="h-4 w-4" />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-[var(--text-strong)] truncate">
                                                {item.label}
                                            </p>
                                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                                                {item.desc}
                                            </p>
                                        </div>
                                    </Link>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom Row: Recent Clients + Recent Candidates + Latest Jobs */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                {/* Recent Clients Table (5 cols) */}
                <div className="xl:col-span-5 rounded-[var(--radius-md)] bg-[var(--surface)] shadow-[var(--shadow-sm)] border border-[var(--border)] overflow-hidden flex flex-col">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                        <div>
                            <h2 className="text-[13px] font-semibold text-[var(--text-strong)]">Recent Clients</h2>
                            <p className="text-[11px] text-[var(--text-muted)]">Latest additions to your pipeline</p>
                        </div>
                        <Link href="/clients" className="text-xs font-semibold text-[var(--accent)] hover:underline">
                            View all
                        </Link>
                    </div>
                    <div className="overflow-x-auto flex-1">
                        <table className="min-w-full divide-y divide-[var(--border-subtle)] text-xs">
                            <thead className={TABLE_HEADER_BG_CLASS}>
                                <tr className={TABLE_HEADER_BORDER_CLASS}>
                                    <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                        Client
                                    </th>
                                    <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                        Company
                                    </th>
                                    <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                        Status
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--surface)]">
                                {recentLeads.map((lead) => (
                                    <tr key={lead.id} className="hover:bg-[var(--surface-selected)] transition-colors">
                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                            <div className="font-medium text-[var(--text-strong)]">
                                                {[lead.first_name, lead.last_name].filter(Boolean).join(' ') || `Client #${lead.id}`}
                                            </div>
                                            <div className="text-[11px] text-[var(--text-subtle)] truncate max-w-[160px]">
                                                {lead.email || '—'}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap text-[var(--text-muted)] truncate max-w-[130px]">
                                            {lead.company_name || '—'}
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                            <span
                                                className={cn(
                                                    'inline-flex items-center rounded-[var(--radius-full)] px-2 py-0.5 text-[10px] font-semibold capitalize',
                                                    clientStatusBadgeClass(lead.status),
                                                )}
                                            >
                                                {lead.status || 'N/A'}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                                {!isLoading && recentLeads.length === 0 && (
                                    <tr>
                                        <td colSpan={3} className="px-3 py-8 text-center text-xs text-[var(--text-subtle)]">
                                            No clients found.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Recent Candidates (4 cols) */}
                <div className="xl:col-span-4 rounded-[var(--radius-md)] bg-[var(--surface)] shadow-[var(--shadow-sm)] border border-[var(--border)] p-4 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
                        <div>
                            <h2 className="text-[13px] font-semibold text-[var(--text-strong)]">Recent Candidates</h2>
                            <p className="text-[11px] text-[var(--text-muted)]">Newest profiles in your pool</p>
                        </div>
                        <Link href="/candidates" className="text-xs font-semibold text-[var(--accent)] hover:underline">
                            View all
                        </Link>
                    </div>

                    <ul className="mt-3 space-y-2.5 flex-1">
                        {recentCandidates.map((candidate) => {
                            const cfg = statusConfigForApiValue(candidate.status);
                            const roleText =
                                candidate.job_applied_for ||
                                candidate.designation_applied_for ||
                                candidate.current_designation ||
                                candidate.primary_email ||
                                '—';
                            return (
                                <li
                                    key={candidate.id}
                                    className="flex items-center justify-between gap-2.5 rounded-[var(--radius-sm)] px-2 py-1.5 -mx-2 hover:bg-[var(--surface-muted)] transition-colors"
                                >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent-strong)]">
                                            {getInitials(candidate.full_name)}
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-[var(--text-strong)] truncate">
                                                {candidate.full_name || `Candidate #${candidate.id}`}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                                                {roleText}
                                                {candidate.years_of_experience != null
                                                    ? ` · ${candidate.years_of_experience} yrs`
                                                    : ''}
                                            </p>
                                        </div>
                                    </div>
                                    <span
                                        className={cn(
                                            'inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-full)] px-2 py-0.5 text-[10px] font-semibold',
                                            cfg.bg,
                                            cfg.text,
                                        )}
                                    >
                                        <span className={cn('h-1.5 w-1.5 rounded-full', cfg.dot)} />
                                        {cfg.label}
                                    </span>
                                </li>
                            );
                        })}
                        {!isLoading && recentCandidates.length === 0 && (
                            <li className="py-6 text-center text-xs text-[var(--text-subtle)]">
                                No candidates found.
                            </li>
                        )}
                    </ul>
                </div>

                {/* Latest Open Jobs (3 cols) */}
                <div className="xl:col-span-3 rounded-[var(--radius-md)] bg-[var(--surface)] shadow-[var(--shadow-sm)] border border-[var(--border)] p-4 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
                        <div>
                            <h2 className="text-[13px] font-semibold text-[var(--text-strong)]">Latest Jobs</h2>
                            <p className="text-[11px] text-[var(--text-muted)]">Recent requisitions</p>
                        </div>
                        <Link href="/jobs" className="text-xs font-semibold text-[var(--accent)] hover:underline">
                            View all
                        </Link>
                    </div>

                    <ul className="mt-3 space-y-2.5 flex-1">
                        {recentJobs.map((job) => {
                            const title =
                                job.client_job_designation ||
                                job.industry_designation ||
                                `Job #${job.id}`;
                            const company = job.lead?.company_name || job.job_location || 'General';
                            const isOpen = (job.status || '').toLowerCase() === 'open';
                            return (
                                <li
                                    key={job.id}
                                    className="flex items-start justify-between gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 -mx-2 hover:bg-[var(--surface-muted)] transition-colors"
                                >
                                    <div className="min-w-0">
                                        <Link
                                            href={`/jobs/${job.id}`}
                                            className="text-xs font-semibold text-[var(--text-strong)] hover:text-[var(--accent)] transition-colors block truncate"
                                        >
                                            {title}
                                        </Link>
                                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                                            {company}
                                            {job.job_type ? ` · ${job.job_type}` : ''}
                                        </p>
                                    </div>
                                    <span
                                        className={cn(
                                            'shrink-0 rounded-[var(--radius-full)] px-2 py-0.5 text-[10px] font-semibold capitalize',
                                            isOpen
                                                ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                                : 'bg-[var(--surface-muted)] text-[var(--text-muted)]',
                                        )}
                                    >
                                        {job.status || 'Open'}
                                    </span>
                                </li>
                            );
                        })}
                        {!isLoading && recentJobs.length === 0 && (
                            <li className="py-6 text-center text-xs text-[var(--text-subtle)]">
                                No jobs found.
                            </li>
                        )}
                    </ul>
                </div>
            </div>
        </div>
    );
}
