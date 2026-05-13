import type { CandidateListQueryParams } from '@/modules/candidates/services/candidateService';

export const candidateKeys = {
    all: ['candidates'] as const,
    lists: () => [...candidateKeys.all, 'list'] as const,
    list: (params: CandidateListQueryParams) => [...candidateKeys.lists(), params] as const,
    bestMatch: (jobId: number, page: number, pageSize: number) =>
        [...candidateKeys.all, 'bestMatch', jobId, page, pageSize] as const,
    detail: (id: number | string) => [...candidateKeys.all, 'detail', id] as const,
};
