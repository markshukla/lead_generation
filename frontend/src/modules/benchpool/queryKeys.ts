import type { BenchPoolListQueryParams } from '@/modules/benchpool/services/benchpoolService';

export const benchpoolKeys = {
    all: ['benchpool'] as const,
    lists: () => [...benchpoolKeys.all, 'list'] as const,
    list: (params: BenchPoolListQueryParams) => [...benchpoolKeys.lists(), params] as const,
    details: () => [...benchpoolKeys.all, 'detail'] as const,
    detail: (id: string | number) => [...benchpoolKeys.details(), id] as const,
};
