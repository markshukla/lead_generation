import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Candidate } from '@/modules/candidates/services/candidateService';
import { candidateService } from '@/modules/candidates/services/candidateService';
import {
    buildCandidateListPageParams,
    fetchAllCandidatesForList,
    parseCandidateListResponse,
    resolveSelectedCandidatesForList,
} from '@/modules/candidates/utils/candidateListResolution';

vi.mock('@/modules/candidates/services/candidateService', () => ({
    candidateService: {
        getCandidates: vi.fn(),
    },
}));

function makeCandidate(id: number): Candidate {
    return {
        id,
        full_name: `Candidate ${id}`,
        primary_email: `c${id}@example.com`,
        status: 'New',
    } as Candidate;
}

describe('candidateListResolution', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('parses paginated and array responses', () => {
        expect(parseCandidateListResponse([makeCandidate(1)])).toEqual({
            rows: [makeCandidate(1)],
            count: 1,
        });
        expect(
            parseCandidateListResponse({ results: [makeCandidate(2)], count: 5 }),
        ).toEqual({
            rows: [makeCandidate(2)],
            count: 5,
        });
    });

    it('buildCandidateListPageParams preserves filters and replaces page only', () => {
        const params = buildCandidateListPageParams(
            {
                page: 3,
                best_match_job: 42,
                search: 'react',
                status: 'new',
                ordering: '-updated_at',
                years_exp_min: '2',
            },
            2,
        );
        expect(params).toEqual({
            page: 2,
            best_match_job: 42,
            search: 'react',
            status: 'new',
            ordering: '-updated_at',
            years_exp_min: '2',
        });
    });

    it('resolveSelectedCandidatesForList uses visible rows without extra requests', async () => {
        const visible = [makeCandidate(1), makeCandidate(2)];
        const result = await resolveSelectedCandidatesForList(
            new Set([1]),
            visible,
            2,
            { best_match_job: 42, page: 1 },
        );
        expect(result).toHaveLength(1);
        expect(result[0]?.id).toBe(1);
        expect(candidateService.getCandidates).not.toHaveBeenCalled();
    });

    it('resolveSelectedCandidatesForList reuses list params across pages', async () => {
        vi.mocked(candidateService.getCandidates)
            .mockResolvedValueOnce({ results: [makeCandidate(1)], count: 2 })
            .mockResolvedValueOnce({ results: [makeCandidate(2)], count: 2 });

        const listParams = {
            best_match_job: 42,
            page: 1,
            search: 'dheeraj',
            ordering: '-updated_at',
        };
        const result = await resolveSelectedCandidatesForList(
            new Set([2]),
            [makeCandidate(1)],
            2,
            listParams,
            { pageSize: 1 },
        );

        expect(result.map((candidate) => candidate.id)).toEqual([2]);
        expect(candidateService.getCandidates).toHaveBeenNthCalledWith(
            1,
            { ...listParams, page: 1 },
            expect.any(Object),
        );
        expect(candidateService.getCandidates).toHaveBeenNthCalledWith(
            2,
            { ...listParams, page: 2 },
            expect.any(Object),
        );
    });

    it('fetchAllCandidatesForList paginates until total count is reached', async () => {
        vi.mocked(candidateService.getCandidates)
            .mockResolvedValueOnce({ results: [makeCandidate(1)], count: 3 })
            .mockResolvedValueOnce({ results: [makeCandidate(2)], count: 3 })
            .mockResolvedValueOnce({ results: [makeCandidate(3)], count: 3 });

        const listParams = { best_match_job: 42, page: 2, status: 'shortlisted' };
        const result = await fetchAllCandidatesForList(3, listParams, { pageSize: 1 });

        expect(result.map((candidate) => candidate.id)).toEqual([1, 2, 3]);
        expect(candidateService.getCandidates).toHaveBeenCalledTimes(3);
        expect(candidateService.getCandidates).toHaveBeenNthCalledWith(
            1,
            { ...listParams, page: 1 },
            expect.any(Object),
        );
    });

    it('fetchAllCandidatesForList deduplicates repeated ids and stops on empty page', async () => {
        vi.mocked(candidateService.getCandidates)
            .mockResolvedValueOnce({ results: [makeCandidate(1), makeCandidate(1)], count: 2 })
            .mockResolvedValueOnce({ results: [], count: 2 });

        const result = await fetchAllCandidatesForList(2, { best_match_job: 42, page: 5 }, { pageSize: 1 });
        expect(result).toHaveLength(1);
        expect(candidateService.getCandidates).toHaveBeenCalledTimes(2);
    });

    it('fetchAllCandidatesForList returns empty array for zero total count', async () => {
        const result = await fetchAllCandidatesForList(0, { best_match_job: 42, page: 1 });
        expect(result).toEqual([]);
        expect(candidateService.getCandidates).not.toHaveBeenCalled();
    });

    it('propagates abort errors', async () => {
        const controller = new AbortController();
        controller.abort();
        await expect(
            fetchAllCandidatesForList(10, { best_match_job: 42, page: 1 }, { signal: controller.signal }),
        ).rejects.toMatchObject({ name: 'AbortError' });
    });
});
