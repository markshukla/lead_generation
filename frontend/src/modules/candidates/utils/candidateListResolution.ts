import type { Candidate, CandidateListQueryParams } from '@/modules/candidates/services/candidateService';
import { candidateService } from '@/modules/candidates/services/candidateService';

export const DEFAULT_CANDIDATE_LIST_PAGE_SIZE = 10;

export type CandidateListPageResult = {
    rows: Candidate[];
    count: number;
};

export function parseCandidateListResponse(res: unknown): CandidateListPageResult {
    if (Array.isArray(res)) {
        return { rows: res, count: res.length };
    }
    if (res && typeof res === 'object' && 'results' in res && Array.isArray((res as { results: unknown }).results)) {
        const paginated = res as { count?: number; results: Candidate[] };
        return { rows: paginated.results, count: paginated.count ?? paginated.results.length };
    }
    return { rows: [], count: 0 };
}

/** Reuses the exact list query as the table, swapping only the page number. */
export function buildCandidateListPageParams(
    listParams: CandidateListQueryParams,
    page: number,
): CandidateListQueryParams {
    return { ...listParams, page };
}

function appendUniqueCandidates(target: Candidate[], rows: Candidate[], seenIds: Set<number>): void {
    for (const candidate of rows) {
        if (typeof candidate.id === 'number') {
            if (seenIds.has(candidate.id)) continue;
            seenIds.add(candidate.id);
        }
        target.push(candidate);
    }
}

export async function fetchAllCandidatesForList(
    totalCount: number,
    listParams: CandidateListQueryParams,
    options?: {
        pageSize?: number;
        signal?: AbortSignal;
    },
): Promise<Candidate[]> {
    if (totalCount <= 0) return [];

    const pageSize = options?.pageSize ?? DEFAULT_CANDIDATE_LIST_PAGE_SIZE;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const all: Candidate[] = [];
    const seenIds = new Set<number>();
    let resolvedTotalCount = totalCount;

    for (let page = 1; page <= totalPages; page += 1) {
        if (options?.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }

        const { rows, count } = parseCandidateListResponse(
            await candidateService.getCandidates(buildCandidateListPageParams(listParams, page), {
                signal: options?.signal,
            }),
        );

        if (page === 1 && count > 0) {
            resolvedTotalCount = count;
        }

        if (rows.length === 0) break;

        appendUniqueCandidates(all, rows, seenIds);

        if (all.length >= resolvedTotalCount) break;
    }

    return all;
}

export async function resolveSelectedCandidatesForList(
    selectedIds: Set<number>,
    visibleCandidates: Candidate[],
    totalCount: number,
    listParams: CandidateListQueryParams,
    options?: {
        pageSize?: number;
        signal?: AbortSignal;
    },
): Promise<Candidate[]> {
    if (selectedIds.size === 0) return [];

    const pageSize = options?.pageSize ?? DEFAULT_CANDIDATE_LIST_PAGE_SIZE;
    const selected = new Map<number, Candidate>();

    for (const candidate of visibleCandidates) {
        if (typeof candidate.id !== 'number' || !selectedIds.has(candidate.id)) continue;
        selected.set(candidate.id, candidate);
    }

    if (selected.size >= selectedIds.size) {
        return [...selectedIds]
            .map((id) => selected.get(id))
            .filter((candidate): candidate is Candidate => candidate != null);
    }

    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    for (let page = 1; page <= totalPages; page += 1) {
        if (options?.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }

        const { rows } = parseCandidateListResponse(
            await candidateService.getCandidates(buildCandidateListPageParams(listParams, page), {
                signal: options?.signal,
            }),
        );

        if (rows.length === 0) break;

        for (const candidate of rows) {
            if (typeof candidate.id === 'number' && selectedIds.has(candidate.id)) {
                selected.set(candidate.id, candidate);
            }
        }

        if (selected.size >= selectedIds.size) break;
    }

    return [...selectedIds]
        .map((id) => selected.get(id))
        .filter((candidate): candidate is Candidate => candidate != null);
}
