'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getApiError } from '@/lib/apiUtils';
import {
    benchpoolService,
    type BenchPoolCandidate,
    type BenchPoolWritablePayload,
} from '@/modules/benchpool/services/benchpoolService';
import { benchpoolKeys } from '@/modules/benchpool/queryKeys';

export function usePatchBenchPoolCandidate() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async ({
            id,
            data,
        }: {
            id: number | string;
            data: Partial<BenchPoolWritablePayload>;
        }) => benchpoolService.updateCandidate(id, data),
        onSuccess: (updated: BenchPoolCandidate) => {
            queryClient.setQueryData<BenchPoolCandidate>(benchpoolKeys.detail(updated.id), updated);
            void queryClient.invalidateQueries({
                queryKey: benchpoolKeys.lists(),
                refetchType: 'all',
            });
        },
        onError: (err) => {
            toast.error(getApiError(err) || 'Failed to update candidate.');
        },
    });
}
