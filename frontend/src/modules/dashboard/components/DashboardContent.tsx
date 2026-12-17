'use client';

import { useEffect, useState } from 'react';
import { leadsService, type LeadListItem } from '@/modules/leads/services/leadsService';
import { candidateService } from '@/modules/candidates/services/candidateService';
import { jobsService } from '@/modules/jobs/services/jobsService';
import { getApiError } from '@/lib/apiUtils';
import { TABLE_HEADER_BG_CLASS, TABLE_HEADER_BORDER_CLASS } from '@/shared/table/tableStyles';

type Lead = LeadListItem;

interface CandidateSummary {
    id: number;
    full_name?: string;
    email?: string;
    status?: string;
    created_at?: string;
}

interface JobSummary {
    id: number;
    title?: string;
    status?: string;
    created_at?: string;
}

interface DashboardStats {
    total_leads: number;
    total_candidates: number;
    total_jobs: number;
    conversion_rate: number;
}

export function DashboardContent() {
    const [stats, setStats] = useState<DashboardStats | null>(null);
    const [recentLeads, setRecentLeads] = useState<Lead[]>([]);
    const [recentCandidates, setRecentCandidates] = useState<CandidateSummary[]>([]);
    const [recentJobs, setRecentJobs] = useState<JobSummary[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        async function fetchData() {
            setIsLoading(true);
            setError('');

            try {
                const [leadsData, candidatesData, jobsData] = await Promise.all([
                    leadsService.getLeadsList({ page: 1, size: 5 }),
                    candidateService.getCandidates(),
                    jobsService.getJobs(),
                ]);

                const totalLeads = leadsData.count;
                const totalCandidates = Array.isArray(candidatesData)
                    ? candidatesData.length
                    : (candidatesData as { count?: number }).count ?? 0;
                const totalJobs = Array.isArray(jobsData)
                    ? jobsData.length
                    : (jobsData as { count?: number }).count ?? 0;

                const leads: Lead[] = leadsData.results ?? [];
                const candidates: CandidateSummary[] = Array.isArray((candidatesData as { results?: unknown[] })?.results)
                    ? (candidatesData as { results: CandidateSummary[] }).results
                    : Array.isArray(candidatesData) ? (candidatesData as CandidateSummary[]) : [];
                const jobs: JobSummary[] = Array.isArray((jobsData as { results?: unknown[] })?.results)
                    ? (jobsData as { results: JobSummary[] }).results
                    : Array.isArray(jobsData) ? (jobsData as JobSummary[]) : [];

                setRecentLeads(leads.slice(0, 5));
                setRecentCandidates(candidates.slice(0, 5));
                setRecentJobs(jobs.slice(0, 5));

                const conversionRate =
                    totalLeads > 0 ? Math.round((totalCandidates / totalLeads) * 100) : 0;

                setStats({
                    total_leads: totalLeads,
                    total_candidates: totalCandidates,
                    total_jobs: totalJobs,
                    conversion_rate: conversionRate,
                });
            } catch (err) {
                setError(getApiError(err) || 'Failed to load dashboard data.');
            } finally {
                setIsLoading(false);
            }
        }

        fetchData();
    }, []);

    return (
        <div className="space-y-5">
            <div className="border-b border-[var(--border-subtle)] pb-4">
                <h1 className="text-xl font-semibold text-[var(--text-strong)]">
                    Overview
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)]">
                    High-level snapshot of your clients, candidates, and jobs, powered by live data.
                </p>
            </div>

            {error && (
                <div className="p-3 rounded-[var(--radius-md)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] text-sm text-[var(--danger)]">
                    {error}
                </div>
            )}

            {/* Compact KPI strip matching corely KpiCard */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col justify-between transition-colors hover:border-[var(--border-strong)]">
                    <div className="flex items-start justify-between mb-1">
                        <span className="text-xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                            {stats ? stats.total_leads : isLoading ? '—' : 0}
                        </span>
                        <span className="h-2 w-2 rounded-full bg-[var(--accent)] mt-1" />
                    </div>
                    <div>
                        <p className="text-[11px] font-medium text-[var(--text-muted)] truncate">Total Clients</p>
                        <p className="text-[10px] text-[var(--text-subtle)] mt-0.5">All CRM records</p>
                    </div>
                </div>

                <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col justify-between transition-colors hover:border-[var(--border-strong)]">
                    <div className="flex items-start justify-between mb-1">
                        <span className="text-xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                            {stats ? stats.total_candidates : isLoading ? '—' : 0}
                        </span>
                        <span className="h-2 w-2 rounded-full bg-emerald-500 mt-1" />
                    </div>
                    <div>
                        <p className="text-[11px] font-medium text-[var(--text-muted)] truncate">Active Candidates</p>
                        <p className="text-[10px] text-[var(--text-subtle)] mt-0.5">Talent pipeline</p>
                    </div>
                </div>

                <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col justify-between transition-colors hover:border-[var(--border-strong)]">
                    <div className="flex items-start justify-between mb-1">
                        <span className="text-xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                            {stats ? stats.total_jobs : isLoading ? '—' : 0}
                        </span>
                        <span className="h-2 w-2 rounded-full bg-cyan-500 mt-1" />
                    </div>
                    <div>
                        <p className="text-[11px] font-medium text-[var(--text-muted)] truncate">Open Jobs</p>
                        <p className="text-[10px] text-[var(--text-subtle)] mt-0.5">Active requisitions</p>
                    </div>
                </div>

                <div className="rounded border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col justify-between transition-colors hover:border-[var(--border-strong)]">
                    <div className="flex items-start justify-between mb-1">
                        <span className="text-xl font-bold text-[var(--text-strong)] leading-none tabular-nums">
                            {stats ? `${stats.conversion_rate}%` : isLoading ? '—' : '0%'}
                        </span>
                        <span className="h-2 w-2 rounded-full bg-amber-500 mt-1" />
                    </div>
                    <div>
                        <p className="text-[11px] font-medium text-[var(--text-muted)] truncate">Client → Candidate Rate</p>
                        <p className="text-[10px] text-[var(--text-subtle)] mt-0.5">Conversion rate</p>
                    </div>
                </div>
            </div>

            {/* Two-column layout for recent activity */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <div className="xl:col-span-2 space-y-4">
                    {/* Recent clients table */}
                    <div className="rounded-[var(--radius-md)] bg-[var(--surface)] shadow-[var(--shadow-sm)] border border-[var(--border)] overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                            <div>
                                <h2 className="text-[13px] font-semibold text-[var(--text-strong)]">
                                    Recent Clients
                                </h2>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                    Latest clients from your pipeline (live from API)
                                </p>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-[var(--border-subtle)] text-xs">
                                <thead className={TABLE_HEADER_BG_CLASS}>
                                    <tr className={TABLE_HEADER_BORDER_CLASS}>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                            Client
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                            Email
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                            Status
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                                            Created
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--surface)]">
                                    {recentLeads.map((lead) => (
                                        <tr key={lead.id} className="hover:bg-[var(--surface-muted)] transition-colors">
                                            <td className="px-3 py-2 whitespace-nowrap text-xs font-medium text-[var(--text-strong)]">
                                                {[lead.first_name, lead.last_name].filter(Boolean).join(' ') || `Client #${lead.id}`}
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap text-xs text-[var(--text-muted)]">
                                                {lead.email || '—'}
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap text-xs">
                                                <span className="inline-flex items-center rounded-[var(--radius-full)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-strong)]">
                                                    {lead.status || 'N/A'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap text-xs text-[var(--text-subtle)]">
                                                {lead.created_at
                                                    ? new Date(lead.created_at).toLocaleDateString()
                                                    : '—'}
                                            </td>
                                        </tr>
                                    ))}
                                    {!isLoading && recentLeads.length === 0 && (
                                        <tr>
                                            <td
                                                colSpan={4}
                                                className="px-3 py-6 text-center text-xs text-[var(--text-subtle)]"
                                            >
                                                No clients found.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Right column: candidates & jobs summary cards */}
                <div className="space-y-4">
                    <div className="rounded-[var(--radius-md)] bg-[var(--surface)] shadow-[var(--shadow-sm)] border border-[var(--border)] p-4">
                        <h2 className="text-[13px] font-semibold text-[var(--text-strong)] mb-3">
                            Recent Candidates
                        </h2>
                        <ul className="space-y-2.5">
                            {recentCandidates.map((candidate) => (
                                <li
                                    key={candidate.id}
                                    className="flex items-center justify-between text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-medium text-[var(--text-strong)] truncate">
                                            {candidate.full_name || `Candidate #${candidate.id}`}
                                        </p>
                                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                                            {candidate.email || candidate.status || '—'}
                                        </p>
                                    </div>
                                    <span className="ml-2 inline-flex items-center rounded-[var(--radius-full)] bg-[var(--surface-muted)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                                        {candidate.status || 'New'}
                                    </span>
                                </li>
                            ))}
                            {!isLoading && recentCandidates.length === 0 && (
                                <li className="text-xs text-[var(--text-subtle)]">No candidates found.</li>
                            )}
                        </ul>
                    </div>

                    <div className="rounded-[var(--radius-md)] bg-[var(--surface)] shadow-[var(--shadow-sm)] border border-[var(--border)] p-4">
                        <h2 className="text-[13px] font-semibold text-[var(--text-strong)] mb-3">
                            Recent Jobs
                        </h2>
                        <ul className="space-y-2.5">
                            {recentJobs.map((job) => (
                                <li
                                    key={job.id}
                                    className="flex items-center justify-between text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-medium text-[var(--text-strong)] truncate">
                                            {job.title || `Job #${job.id}`}
                                        </p>
                                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                                            {job.status || '—'}
                                        </p>
                                    </div>
                                    <span className="ml-2 inline-flex items-center rounded-[var(--radius-full)] bg-[var(--surface-muted)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                                        {job.status || 'Open'}
                                    </span>
                                </li>
                            ))}
                            {!isLoading && recentJobs.length === 0 && (
                                <li className="text-xs text-[var(--text-subtle)]">No jobs found.</li>
                            )}
                        </ul>
                    </div>
                </div>
            </div>
        </div>
    );
}

