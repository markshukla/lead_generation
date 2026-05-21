'use client';

import { useEffect, useState } from 'react';
import { leadsService, type LeadListItem } from '@/modules/leads/services/leadsService';
import { candidateService } from '@/modules/candidates/services/candidateService';
import { jobsService } from '@/modules/jobs/services/jobsService';
import { getApiError } from '@/lib/apiUtils';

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
                    leadsService.getLeads(),
                    candidateService.getCandidates(),
                    jobsService.getJobs(),
                ]);

                const totalLeads = Array.isArray(leadsData)
                    ? leadsData.length
                    : (leadsData as { count?: number }).count ?? 0;
                const totalCandidates = Array.isArray(candidatesData)
                    ? candidatesData.length
                    : (candidatesData as { count?: number }).count ?? 0;
                const totalJobs = Array.isArray(jobsData)
                    ? jobsData.length
                    : (jobsData as { count?: number }).count ?? 0;

                const leads: Lead[] = Array.isArray((leadsData as { results?: unknown[] })?.results)
                    ? (leadsData as { results: Lead[] }).results
                    : Array.isArray(leadsData) ? (leadsData as Lead[]) : [];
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
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">
                    Overview
                </h1>
                <p className="mt-1 text-sm text-gray-500">
                    High-level snapshot of your clients, candidates, and jobs, powered by live data.
                </p>
            </div>

            {error && (
                <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">
                    {error}
                </div>
            )}

            {/* KPI cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5 flex flex-col">
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                        Total Clients
                    </p>
                    <p className="mt-2 text-2xl font-bold text-gray-900">
                        {stats ? stats.total_leads : isLoading ? '—' : 0}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">All time</p>
                </div>

                <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5 flex flex-col">
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                        Active Candidates
                    </p>
                    <p className="mt-2 text-2xl font-bold text-gray-900">
                        {stats ? stats.total_candidates : isLoading ? '—' : 0}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">All time</p>
                </div>

                <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5 flex flex-col">
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                        Open Jobs
                    </p>
                    <p className="mt-2 text-2xl font-bold text-gray-900">
                        {stats ? stats.total_jobs : isLoading ? '—' : 0}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">All time</p>
                </div>

                <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5 flex flex-col">
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                        Client → Candidate Rate
                    </p>
                    <p className="mt-2 text-2xl font-bold text-gray-900">
                        {stats ? `${stats.conversion_rate}%` : isLoading ? '—' : '0%'}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">Conversion rate</p>
                </div>
            </div>

            {/* Two-column layout for recent activity */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                <div className="xl:col-span-2 space-y-4">
                    {/* Recent clients table */}
                    <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h2 className="text-sm font-semibold text-gray-900">
                                    Recent Clients
                                </h2>
                                <p className="text-xs text-gray-500">
                                    Latest clients from your pipeline (live from API)
                                </p>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-100 text-sm">
                                <thead className="bg-gray-50">
                                    <tr>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                                            Client
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                                            Email
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                                            Status
                                        </th>
                                        <th className="px-3 py-2 text-left text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                                            Created
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 bg-white">
                                    {recentLeads.map((lead) => (
                                        <tr key={lead.id}>
                                            <td className="px-3 py-2 whitespace-nowrap text-sm text-gray-900">
                                                {[lead.first_name, lead.last_name].filter(Boolean).join(' ') || `Client #${lead.id}`}
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap text-sm text-gray-500">
                                                {lead.email || '—'}
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap text-xs">
                                                <span className="inline-flex items-center rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">
                                                    {lead.status || 'N/A'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-400">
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
                                                className="px-3 py-6 text-center text-sm text-gray-400"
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
                    <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5">
                        <h2 className="text-sm font-semibold text-gray-900 mb-3">
                            Recent Candidates
                        </h2>
                        <ul className="space-y-2">
                            {recentCandidates.map((candidate) => (
                                <li
                                    key={candidate.id}
                                    className="flex items-center justify-between text-sm"
                                >
                                    <div className="min-w-0">
                                        <p className="font-medium text-gray-900 truncate">
                                            {candidate.full_name || `Candidate #${candidate.id}`}
                                        </p>
                                        <p className="text-xs text-gray-500 truncate">
                                            {candidate.email || candidate.status || '—'}
                                        </p>
                                    </div>
                                    <span className="ml-2 inline-flex items-center rounded-full bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-500">
                                        {candidate.status || 'New'}
                                    </span>
                                </li>
                            ))}
                            {!isLoading && recentCandidates.length === 0 && (
                                <li className="text-xs text-gray-400">No candidates found.</li>
                            )}
                        </ul>
                    </div>

                    <div className="rounded-2xl bg-white shadow-sm border border-gray-100 p-4 sm:p-5">
                        <h2 className="text-sm font-semibold text-gray-900 mb-3">
                            Recent Jobs
                        </h2>
                        <ul className="space-y-2">
                            {recentJobs.map((job) => (
                                <li
                                    key={job.id}
                                    className="flex items-center justify-between text-sm"
                                >
                                    <div className="min-w-0">
                                        <p className="font-medium text-gray-900 truncate">
                                            {job.title || `Job #${job.id}`}
                                        </p>
                                        <p className="text-xs text-gray-500 truncate">
                                            {job.status || '—'}
                                        </p>
                                    </div>
                                    <span className="ml-2 inline-flex items-center rounded-full bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-500">
                                        {job.status || 'Open'}
                                    </span>
                                </li>
                            ))}
                            {!isLoading && recentJobs.length === 0 && (
                                <li className="text-xs text-gray-400">No jobs found.</li>
                            )}
                        </ul>
                    </div>
                </div>
            </div>
        </div>
    );
}

