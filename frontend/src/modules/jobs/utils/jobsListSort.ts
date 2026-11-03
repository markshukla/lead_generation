import type { Job } from '@/modules/jobs/services/jobsService';

/** Epoch ms for activity sorting; prefers `last_activity_at`, then `updated_at`, then `created_at`. */
export function jobActivityAtMs(job: Job): number {
    const raw = job.last_activity_at ?? job.updated_at ?? job.created_at;
    if (!raw) return 0;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
}

/** @deprecated Use jobActivityAtMs for list sorting. */
export function jobUpdatedAtMs(job: Job): number {
    return jobActivityAtMs(job);
}

export function maxActivityAtMs(jobs: Job[]): number {
    if (!jobs.length) return 0;
    return Math.max(...jobs.map(jobActivityAtMs));
}

/** @deprecated Use maxActivityAtMs. */
export function maxUpdatedAtMs(jobs: Job[]): number {
    return maxActivityAtMs(jobs);
}

/** Compare by activity timestamp; stable tie-break by job id ascending. */
export function compareJobsByActivityAt(
    a: Job,
    b: Job,
    direction: 'asc' | 'desc' = 'desc',
): number {
    const diff = jobActivityAtMs(b) - jobActivityAtMs(a);
    const signed = direction === 'desc' ? diff : -diff;
    if (signed !== 0) return signed;
    return a.id - b.id;
}

/** Newest activity first; stable tie-break by job id ascending. */
export function compareJobsByActivityAtDesc(a: Job, b: Job): number {
    return compareJobsByActivityAt(a, b, 'desc');
}

export const JOBS_ACTIVITY_SORT_FIELD = 'last_activity_at';

/** Default Jobs list sort: latest recruitment activity first (matches API default). */
export function isDefaultJobsActivitySort(
    columnSort: { key: string; direction: 'asc' | 'desc' } | null | undefined,
): boolean {
    return (
        !columnSort ||
        (columnSort.key === JOBS_ACTIVITY_SORT_FIELD && columnSort.direction === 'desc')
    );
}

/** Ensure job rows are newest-activity-first (stable tie-break on id). */
export function sortJobsByActivityDesc(jobs: Job[]): Job[] {
    return [...jobs].sort(compareJobsByActivityAtDesc);
}

/** @deprecated Use compareJobsByActivityAtDesc. */
export function compareJobsByUpdatedAtDesc(a: Job, b: Job): number {
    return compareJobsByActivityAtDesc(a, b);
}

/** @deprecated Use compareJobsByActivityAt. */
export function compareJobsByUpdatedAt(
    a: Job,
    b: Job,
    direction: 'asc' | 'desc' = 'desc',
): number {
    return compareJobsByActivityAt(a, b, direction);
}

/** Compare job groups by most recent activity; tie-break by group key name. */
export function compareJobGroupsByMaxUpdatedAtDesc(
    [, jobsA]: [string, Job[]],
    [, jobsB]: [string, Job[]],
): number {
    const diff = maxActivityAtMs(jobsB) - maxActivityAtMs(jobsA);
    if (diff !== 0) return diff;
    return 0;
}

/** Sort group entries by max activity, then group key alphabetically. */
export function sortJobGroupEntries(
    entries: [string, Job[]][],
    direction: 'asc' | 'desc' = 'desc',
): [string, Job[]][] {
    return [...entries].sort(([keyA, jobsA], [keyB, jobsB]) => {
        const diff = maxActivityAtMs(jobsB) - maxActivityAtMs(jobsA);
        const signed = direction === 'desc' ? diff : -diff;
        if (signed !== 0) return signed;
        return keyA.localeCompare(keyB);
    });
}

/** Job with the latest activity in the group (for company summary rows). */
export function newestJobByActivityAt(jobs: Job[]): Job {
    if (!jobs.length) {
        throw new Error('newestJobByActivityAt requires at least one job');
    }
    return [...jobs].sort(compareJobsByActivityAtDesc)[0];
}

/** @deprecated Use newestJobByActivityAt. */
export function newestJobByUpdatedAt(jobs: Job[]): Job {
    return newestJobByActivityAt(jobs);
}

/** Epoch ms from `created_at` for sorting. */
export function jobCreatedAtMs(job: Job): number {
    const raw = job.created_at;
    if (!raw) return 0;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
}

export function maxCreatedAtMs(jobs: Job[]): number {
    if (!jobs.length) return 0;
    return Math.max(...jobs.map(jobCreatedAtMs));
}

/** Newest created first; stable tie-break by job id ascending. */
export function compareJobsByCreatedAtDesc(a: Job, b: Job): number {
    const diff = jobCreatedAtMs(b) - jobCreatedAtMs(a);
    if (diff !== 0) return diff;
    return a.id - b.id;
}

/** Job with the latest `created_at` in the group (for company summary rows). */
export function newestJobByCreatedAt(jobs: Job[]): Job {
    if (!jobs.length) {
        throw new Error('newestJobByCreatedAt requires at least one job');
    }
    return [...jobs].sort(compareJobsByCreatedAtDesc)[0];
}

/** Sort group entries by max created_at desc, then group key alphabetically. */
export function sortJobGroupEntriesByCreatedAtDesc(entries: [string, Job[]][]): [string, Job[]][] {
    return [...entries].sort(([keyA, jobsA], [keyB, jobsB]) => {
        const diff = maxCreatedAtMs(jobsB) - maxCreatedAtMs(jobsA);
        if (diff !== 0) return diff;
        return keyA.localeCompare(keyB);
    });
}
