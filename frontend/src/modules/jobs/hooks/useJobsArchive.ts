'use client';

import { useCallback } from 'react';
import { jobsService } from '@/modules/jobs/services/jobsService';

async function mapSequential<T>(items: T[], fn: (item: T) => Promise<unknown>): Promise<void> {
    for (const item of items) {
        await fn(item);
    }
}

/**
 * Backend-backed archive actions (Phase 1 — job_descriptions only).
 * Company/title-group archive restores map to bulk per-job API calls.
 */
export function useJobsArchiveActions() {
    const archiveJob = useCallback(async (jobId: number) => {
        return jobsService.archiveJob(jobId);
    }, []);

    const restoreJob = useCallback(async (jobId: number) => {
        return jobsService.restoreJob(jobId);
    }, []);

    const archiveJobs = useCallback(async (jobIds: number[]) => {
        const unique = [...new Set(jobIds.filter((id) => Number.isFinite(id) && id > 0))];
        await mapSequential(unique, (id) => jobsService.archiveJob(id));
    }, []);

    const restoreJobs = useCallback(async (jobIds: number[]) => {
        const unique = [...new Set(jobIds.filter((id) => Number.isFinite(id) && id > 0))];
        await mapSequential(unique, (id) => jobsService.restoreJob(id));
    }, []);

    return {
        archiveJob,
        restoreJob,
        archiveJobs,
        restoreJobs,
    };
}
