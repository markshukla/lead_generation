import type { Job } from '@/modules/jobs/services/jobsService';

export function jobDesignationKey(job: Job): string {
    return (job.client_job_designation ?? job.industry_designation ?? '').trim().toLowerCase();
}

export function jobLeadId(job: Job): number | null {
    const id = job.lead_id ?? job.lead?.id;
    return typeof id === 'number' && Number.isFinite(id) ? id : null;
}

/** Openings at the same company with the same job title (related requisitions). */
export function getRelatedJobOpenings(job: Job, allJobs: Job[]): Job[] {
    const leadId = jobLeadId(job);
    const titleKey = jobDesignationKey(job);
    if (!leadId || !titleKey) return [job];

    return allJobs.filter((candidate) => {
        return jobLeadId(candidate) === leadId && jobDesignationKey(candidate) === titleKey;
    });
}

export function sumBestMatchCounts(jobs: Job[], counts: Record<number, number>): number {
    return jobs.reduce((total, job) => total + (counts[job.id] ?? 0), 0);
}
