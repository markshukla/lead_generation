import type { Job } from '@/modules/jobs/services/jobsService';

/** Stable UI grouping key for client company rows (matches backend lead company identity). */
export function jobCompanyKey(job: Job): string {
    return job.lead?.company_name ?? `Company ${job.lead_id ?? job.id}`;
}

/** Whether a job is archived per backend `job_descriptions.is_archived`. */
export function isJobArchived(job: Job): boolean {
    return job.is_archived === true;
}

/** True when every job in the group is archived (company / title group restore affordance). */
export function areAllJobsArchived(jobs: Job[]): boolean {
    return jobs.length > 0 && jobs.every(isJobArchived);
}
