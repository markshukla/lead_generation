import { describe, expect, it } from 'vitest';
import type { Job } from '@/modules/jobs/services/jobsService';
import {
    compareJobGroupsByMaxUpdatedAtDesc,
    compareJobsByCreatedAtDesc,
    compareJobsByUpdatedAtDesc,
    isDefaultJobsActivitySort,
    jobCreatedAtMs,
    jobUpdatedAtMs,
    maxCreatedAtMs,
    maxUpdatedAtMs,
    newestJobByCreatedAt,
    sortJobGroupEntries,
    sortJobGroupEntriesByCreatedAtDesc,
    sortJobsByActivityDesc,
} from '@/modules/jobs/utils/jobsListSort';

function job(partial: Partial<Job> & { id: number }): Job {
    return { ...partial, id: partial.id };
}

describe('isDefaultJobsActivitySort', () => {
    it('treats null and explicit last_activity_at desc as default', () => {
        expect(isDefaultJobsActivitySort(null)).toBe(true);
        expect(isDefaultJobsActivitySort({ key: 'last_activity_at', direction: 'desc' })).toBe(true);
    });

    it('returns false for asc or other keys', () => {
        expect(isDefaultJobsActivitySort({ key: 'last_activity_at', direction: 'asc' })).toBe(false);
        expect(isDefaultJobsActivitySort({ key: 'updated_at', direction: 'desc' })).toBe(false);
    });
});

describe('sortJobsByActivityDesc', () => {
    it('orders by last_activity_at newest first', () => {
        const sorted = sortJobsByActivityDesc([
            job({ id: 1, last_activity_at: '2026-01-01T00:00:00.000Z' }),
            job({ id: 2, last_activity_at: '2026-10-30T00:00:00.000Z' }),
            job({ id: 3, last_activity_at: '2026-06-01T00:00:00.000Z' }),
        ]);
        expect(sorted.map((j) => j.id)).toEqual([2, 3, 1]);
    });

    it('preserves backend company-group order when already sorted', () => {
        const input = [
            job({ id: 10, last_activity_at: '2026-10-30T09:10:26.408011Z' }),
            job({ id: 7, last_activity_at: '2026-10-30T09:09:53.645075Z' }),
            job({ id: 1, last_activity_at: '2026-10-06T07:04:31.401405Z' }),
        ];
        expect(sortJobsByActivityDesc(input).map((j) => j.id)).toEqual([10, 7, 1]);
    });
});

describe('jobUpdatedAtMs', () => {
    it('prefers last_activity_at when present', () => {
        const j = job({
            id: 1,
            last_activity_at: '2026-03-01T00:00:00.000Z',
            updated_at: '2026-01-10T12:00:00.000Z',
        });
        expect(jobUpdatedAtMs(j)).toBe(Date.parse('2026-03-01T00:00:00.000Z'));
    });

    it('uses updated_at when last_activity_at missing', () => {
        const j = job({ id: 1, updated_at: '2026-01-10T12:00:00.000Z' });
        expect(jobUpdatedAtMs(j)).toBe(Date.parse('2026-01-10T12:00:00.000Z'));
    });

    it('falls back to created_at when updated_at is missing', () => {
        const j = job({ id: 1, created_at: '2026-02-01T00:00:00.000Z' });
        expect(jobUpdatedAtMs(j)).toBe(Date.parse('2026-02-01T00:00:00.000Z'));
    });

    it('returns 0 when no timestamps', () => {
        expect(jobUpdatedAtMs(job({ id: 1 }))).toBe(0);
    });
});

describe('maxUpdatedAtMs', () => {
    it('returns max among jobs', () => {
        const jobs = [
            job({ id: 1, updated_at: '2026-01-01T00:00:00.000Z' }),
            job({ id: 2, updated_at: '2026-03-01T00:00:00.000Z' }),
        ];
        expect(maxUpdatedAtMs(jobs)).toBe(Date.parse('2026-03-01T00:00:00.000Z'));
    });
});

describe('compareJobsByUpdatedAtDesc', () => {
    it('orders newest first', () => {
        const older = job({ id: 1, updated_at: '2026-01-01T00:00:00.000Z' });
        const newer = job({ id: 2, updated_at: '2026-06-01T00:00:00.000Z' });
        expect(compareJobsByUpdatedAtDesc(older, newer)).toBeGreaterThan(0);
        expect(compareJobsByUpdatedAtDesc(newer, older)).toBeLessThan(0);
    });

    it('tie-breaks by id when timestamps equal', () => {
        const ts = '2026-01-01T00:00:00.000Z';
        const a = job({ id: 1, updated_at: ts });
        const b = job({ id: 2, updated_at: ts });
        expect(compareJobsByUpdatedAtDesc(a, b)).toBeLessThan(0);
    });
});

describe('compareJobGroupsByMaxUpdatedAtDesc', () => {
    it('orders group with newer job first', () => {
        const groupA: [string, Job[]] = [
            'Acme',
            [job({ id: 1, updated_at: '2026-01-01T00:00:00.000Z' })],
        ];
        const groupB: [string, Job[]] = [
            'Beta',
            [job({ id: 2, updated_at: '2026-05-01T00:00:00.000Z' })],
        ];
        expect(compareJobGroupsByMaxUpdatedAtDesc(groupA, groupB)).toBeGreaterThan(0);
    });
});

describe('sortJobGroupEntries', () => {
    it('sorts by max updated_at desc then key name', () => {
        const entries: [string, Job[]][] = [
            ['Zeta Co', [job({ id: 1, updated_at: '2026-06-01T00:00:00.000Z' })]],
            ['Alpha Co', [job({ id: 2, updated_at: '2026-06-01T00:00:00.000Z' })]],
            ['Old Co', [job({ id: 3, updated_at: '2026-01-01T00:00:00.000Z' })]],
        ];
        const sorted = sortJobGroupEntries(entries);
        expect(sorted.map(([k]) => k)).toEqual(['Alpha Co', 'Zeta Co', 'Old Co']);
    });
});

describe('jobCreatedAtMs and company sort', () => {
    it('parses created_at', () => {
        const j = job({ id: 1, created_at: '2026-03-15T08:00:00.000Z' });
        expect(jobCreatedAtMs(j)).toBe(Date.parse('2026-03-15T08:00:00.000Z'));
    });

    it('maxCreatedAtMs picks latest posting in group', () => {
        const jobs = [
            job({ id: 1, created_at: '2026-01-01T00:00:00.000Z' }),
            job({ id: 2, created_at: '2026-07-01T00:00:00.000Z' }),
        ];
        expect(maxCreatedAtMs(jobs)).toBe(Date.parse('2026-07-01T00:00:00.000Z'));
    });

    it('compareJobsByCreatedAtDesc orders newest first', () => {
        const older = job({ id: 1, created_at: '2026-01-01T00:00:00.000Z' });
        const newer = job({ id: 2, created_at: '2026-06-01T00:00:00.000Z' });
        expect(compareJobsByCreatedAtDesc(older, newer)).toBeGreaterThan(0);
    });

    it('newestJobByCreatedAt returns latest job', () => {
        const jobs = [
            job({ id: 1, created_at: '2026-01-01T00:00:00.000Z' }),
            job({ id: 2, created_at: '2026-08-01T00:00:00.000Z' }),
        ];
        expect(newestJobByCreatedAt(jobs).id).toBe(2);
    });

    it('sortJobGroupEntriesByCreatedAtDesc ranks latest-added company first', () => {
        const entries: [string, Job[]][] = [
            ['Old Co', [job({ id: 1, created_at: '2026-01-01T00:00:00.000Z' })]],
            ['New Co', [job({ id: 2, created_at: '2026-09-01T00:00:00.000Z' })]],
            ['Mid Co', [job({ id: 3, created_at: '2026-05-01T00:00:00.000Z' })]],
        ];
        const sorted = sortJobGroupEntriesByCreatedAtDesc(entries);
        expect(sorted.map(([k]) => k)).toEqual(['New Co', 'Mid Co', 'Old Co']);
    });
});
