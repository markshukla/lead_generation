import type { QueryClient } from '@tanstack/react-query';

import type { CandidateListQueryParams } from '@/modules/candidates/services/candidateService';

export const candidateKeys = {
    all: ['candidates'] as const,
    lists: () => [...candidateKeys.all, 'list'] as const,
    list: (params: CandidateListQueryParams) => [...candidateKeys.lists(), params] as const,
    bestMatch: (jobId: number, page: number, pageSize: number, ordering?: string) =>
        [...candidateKeys.all, 'bestMatch', jobId, page, pageSize, ordering ?? ''] as const,
    /** Prefix for every best-match list page for a job (invalidation / refetch). */
    bestMatchForJob: (jobId: number) => [...candidateKeys.all, 'bestMatch', jobId] as const,
    detail: (id: number | string) => [...candidateKeys.all, 'detail', id] as const,
};

export const candidateNotesKeys = {
    all: ['candidateNotes'] as const,
    lists: () => [...candidateNotesKeys.all, 'list'] as const,
    list: (candidateId: number | string) => [...candidateNotesKeys.lists(), String(candidateId)] as const,
};

/**
 * Invalidate and refetch all candidate-related queries (including inactive observers).
 * Use after QnA / pipeline updates so Best Match & list views pick up `candidate.status`.
 */
export async function invalidateCandidatePipelineCaches(
    queryClient: QueryClient,
    options?: { jobId?: number },
): Promise<void> {
    await queryClient.invalidateQueries({
        queryKey: candidateKeys.all,
        refetchType: 'all',
    });
    const jid = options?.jobId;
    if (jid != null && Number.isFinite(jid) && jid > 0) {
        await queryClient.invalidateQueries({
            queryKey: candidateKeys.bestMatchForJob(jid),
            refetchType: 'all',
        });
    }
}
