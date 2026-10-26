import type { Job } from '@/modules/jobs/services/jobsService';

/** Epoch ms for sorting; prefers `updated_at`, then `created_at`. */
export function jobUpdatedAtMs(job: Job): number {
    const raw = job.updated_at ?? job.created_at;
    if (!raw) return 0;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
}

export function maxUpdatedAtMs(jobs: Job[]): number {
    if (!jobs.length) return 0;
    return Math.max(...jobs.map(jobUpdatedAtMs));
}

/** Compare by updated_at; stable tie-break by job id ascending. */
export function compareJobsByUpdatedAt(
    a: Job,
    b: Job,
    direction: 'asc' | 'desc' = 'desc',
): number {
    const diff = jobUpdatedAtMs(b) - jobUpdatedAtMs(a);
    const signed = direction === 'desc' ? diff : -diff;
    if (signed !== 0) return signed;
    return a.id - b.id;
}

/** Newest updated first; stable tie-break by job id ascending. */
export function compareJobsByUpdatedAtDesc(a: Job, b: Job): number {
    return compareJobsByUpdatedAt(a, b, 'desc');
}

/** Compare job groups by most recent job update; tie-break by group key name. */
export function compareJobGroupsByMaxUpdatedAtDesc(
    [, jobsA]: [string, Job[]],
    [, jobsB]: [string, Job[]],
): number {
    const diff = maxUpdatedAtMs(jobsB) - maxUpdatedAtMs(jobsA);
    if (diff !== 0) return diff;
    return 0;
}

/** Sort group entries by max updated_at, then group key alphabetically. */
export function sortJobGroupEntries(
    entries: [string, Job[]][],
    direction: 'asc' | 'desc' = 'desc',
): [string, Job[]][] {
    return [...entries].sort(([keyA, jobsA], [keyB, jobsB]) => {
        const diff = maxUpdatedAtMs(jobsB) - maxUpdatedAtMs(jobsA);
        const signed = direction === 'desc' ? diff : -diff;
        if (signed !== 0) return signed;
        return keyA.localeCompare(keyB);
    });
}

/** Job with the latest `updated_at` in the group (for company summary rows). */
export function newestJobByUpdatedAt(jobs: Job[]): Job {
    if (!jobs.length) {
        throw new Error('newestJobByUpdatedAt requires at least one job');
    }
    return [...jobs].sort(compareJobsByUpdatedAtDesc)[0];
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
