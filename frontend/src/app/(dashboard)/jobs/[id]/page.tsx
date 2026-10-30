'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Briefcase, MapPin, Calendar, User, Building2, FileText, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { BackButton } from '@/components/navigation/BackButton';
import { useNavigateBack } from '@/hooks/useNavigateBack';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { jobsService, Job } from '@/modules/jobs/services/jobsService';
import { getJobOwnerDisplayFromJob } from '@/modules/jobs/jobOwnerDisplay';
import { getApiError } from '@/lib/apiUtils';
import { API_ROUTES } from '@/services/apiRoutes';
import { toast } from 'sonner';

const JOB_TYPE_LABELS: Record<string, string> = {
    full_time: 'Full Time',
    part_time: 'Part Time',
    contract: 'Contract',
    remote: 'Remote',
};

const JOB_STATUS_LABELS: Record<string, string> = {
    open: 'Open',
    closed: 'Closed',
    on_hold: 'On Hold',
    draft: 'Draft',
};

const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatSalary = (min?: number, max?: number, currency?: string) => {
    if (min == null && max == null) return '—';
    const cur = currency || '';
    if (min != null && max != null) return `${cur} ${min.toLocaleString()} – ${max.toLocaleString()}`;
    if (min != null) return `${cur} ${min.toLocaleString()}+`;
    if (max != null) return `${cur} Up to ${max.toLocaleString()}`;
    return '—';
};

const formatExperience = (min?: number, max?: number) => {
    if (min == null && max == null) return '—';
    if (min != null && max != null) return `${min} – ${max} years`;
    if (min != null) return `${min}+ years`;
    if (max != null) return `Up to ${max} years`;
    return '—';
};

function JobDetailPageInner() {
    const params = useParams();
    const router = useRouter();
    const { navigateBack } = useNavigateBack();
    const id = params?.id as string | undefined;
    const [job, setJob] = useState<Job | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [deleteSubmitting, setDeleteSubmitting] = useState(false);
    const deleteInFlightRef = useRef(false);

    useEffect(() => {
        const jobId = typeof id === 'string' ? id : Array.isArray(id) ? id[0] : undefined;
        if (!jobId) return;
        const safeId = jobId;
        let cancelled = false;
        async function load() {
            setIsLoading(true);
            setError('');
            try {
                const data = await jobsService.getJob(safeId);
                if (!cancelled) setJob(data);
            } catch (err) {
                if (!cancelled) setError(getApiError(err) || 'Failed to load job.');
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        }
        load();
        return () => { cancelled = true; };
    }, [id]);

    const jobTypeLabel = job?.job_type ? (JOB_TYPE_LABELS[job.job_type] ?? job.job_type.replace(/_/g, ' ')) : '—';
    const jobStatusLabel = job?.status ? (JOB_STATUS_LABELS[job.status] ?? job.status.replace(/_/g, ' ')) : '—';
    const jobOwnerDisplay = getJobOwnerDisplayFromJob(job ?? {});
    const jobTitle = job?.client_job_designation ?? job?.industry_designation ?? 'Job';

    const handleDeleteJob = async () => {
        if (!job || deleteSubmitting || deleteInFlightRef.current) return;
        deleteInFlightRef.current = true;
        setDeleteSubmitting(true);
        try {
            await jobsService.deleteJob(job.id);
            setDeleteConfirmOpen(false);
            toast.success('Job deleted.');
            navigateBack();
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to delete job.');
        } finally {
            deleteInFlightRef.current = false;
            setDeleteSubmitting(false);
        }
    };

    return (
        <div className="space-y-6">
            <BackButton />

            {error && (
                <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">
                    {error}
                </div>
            )}

            {isLoading ? (
                <div className="bg-white rounded-xl border border-gray-100 p-12 text-center text-gray-500">
                    Loading job...
                </div>
            ) : !job ? (
                <div className="bg-white rounded-xl border border-gray-100 p-12 text-center text-gray-500">
                    Job not found.
                </div>
            ) : (
                <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="p-6 sm:p-8">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                            <div>
                                <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
                                    {jobTitle}
                                </h1>
                                <p className="mt-1 text-gray-500 flex items-center gap-2">
                                    <Building2 className="h-4 w-4" />
                                    {job.lead?.company_name ?? '—'}
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => router.push('/candidates')}
                                >
                                    View Candidates
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setDeleteConfirmOpen(true)}
                                    className="gap-2 border-red-200 text-red-700 hover:bg-red-50"
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    Delete Job
                                </Button>
                            </div>
                        </div>

                        <dl className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                            <div className="flex gap-3">
                                <Briefcase className="h-5 w-5 text-gray-400 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Type</dt>
                                    <dd className="mt-1 text-sm font-medium text-gray-900">{jobTypeLabel}</dd>
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <div className="h-5 w-5 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Status</dt>
                                    <dd className="mt-1 text-sm font-medium text-gray-900">{jobStatusLabel}</dd>
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <MapPin className="h-5 w-5 text-gray-400 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Location</dt>
                                    <dd className="mt-1 text-sm font-medium text-gray-900">{job.job_location ?? '—'}</dd>
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <Calendar className="h-5 w-5 text-gray-400 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Posted</dt>
                                    <dd className="mt-1 text-sm font-medium text-gray-900">{formatDate(job.created_at)}</dd>
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <User className="h-5 w-5 text-gray-400 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Job Owner</dt>
                                    <dd className="mt-1 text-sm text-gray-900">
                                        <span className="font-medium text-gray-600">Name:</span>{' '}
                                        {jobOwnerDisplay.nameLabel}
                                    </dd>
                                    {jobOwnerDisplay.email ? (
                                        <dd className="mt-0.5 text-sm text-gray-700">
                                            <span className="font-medium text-gray-600">Email:</span>{' '}
                                            {jobOwnerDisplay.email}
                                        </dd>
                                    ) : null}
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <div className="h-5 w-5 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Salary</dt>
                                    <dd className="mt-1 text-sm font-medium text-gray-900">
                                        {formatSalary(job.salary_min, job.salary_max, job.salary_currency)}
                                    </dd>
                                </div>
                            </div>
                            <div className="flex gap-3">
                                <div className="h-5 w-5 shrink-0 mt-0.5" />
                                <div>
                                    <dt className="text-xs font-medium text-gray-500 uppercase">Experience</dt>
                                    <dd className="mt-1 text-sm font-medium text-gray-900">
                                        {formatExperience(job.experience_min, job.experience_max)}
                                    </dd>
                                </div>
                            </div>
                            {job.jd_description ? (
                                <div className="flex gap-3">
                                    <FileText className="h-5 w-5 text-gray-400 shrink-0 mt-0.5" />
                                    <div>
                                        <dt className="text-xs font-medium text-gray-500 uppercase">Job Description</dt>
                                        <dd className="mt-1">
                                            <DocumentOpenButton
                                                href={job.jd_description}
                                                savedHref={job.jd_description}
                                                previewFetchHref={API_ROUTES.jobs.jdFile(job.id)}
                                                prepareDownloadInPreviewTab
                                                title="Open job description"
                                                resourceName="job description"
                                                unavailableTitle="Job description unavailable"
                                                onUnavailable={(message) => toast.error(message)}
                                                className="gap-1.5 rounded-md border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-semibold text-purple-700 hover:bg-purple-100"
                                            >
                                                <FileText className="h-3.5 w-3.5" aria-hidden />
                                                <span>View JD</span>
                                            </DocumentOpenButton>
                                        </dd>
                                    </div>
                                </div>
                            ) : null}
                        </dl>
                    </div>
                </div>
            )}

            {job ? (
                <ConfirmDialog
                    open={deleteConfirmOpen}
                    title="Delete job"
                    message={`Move "${jobTitle}" to deleted jobs? The job, its JD file, notes, interviews, and shortlist links are kept and can be restored until permanently removed after the retention period.`}
                    confirmLabel={deleteSubmitting ? 'Deleting…' : 'Delete'}
                    confirmVariant="danger"
                    confirmDisabled={deleteSubmitting}
                    cancelDisabled={deleteSubmitting}
                    onConfirm={() => void handleDeleteJob()}
                    onCancel={() => {
                        if (!deleteSubmitting) setDeleteConfirmOpen(false);
                    }}
                />
            ) : null}
        </div>
    );
}

export default function JobDetailPage() {
    return (
        <Suspense
            fallback={
                <div className="bg-white rounded-xl border border-gray-100 p-12 text-center text-gray-500">
                    Loading job...
                </div>
            }
        >
            <JobDetailPageInner />
        </Suspense>
    );
}
