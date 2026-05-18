'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getApiError } from '@/lib/apiUtils';
import {
    candidateService,
    type Candidate,
    type CreateCandidatePayload,
} from '@/modules/candidates/services/candidateService';
import { candidateKeys } from '@/modules/candidates/queryKeys';

export function usePatchCandidate() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async ({
            id,
            data,
        }: {
            id: number | string;
            data: Partial<CreateCandidatePayload>;
        }) => candidateService.updateCandidate(id, data),
        onSuccess: (updated: Candidate) => {
            queryClient.setQueryData<Candidate>(candidateKeys.detail(updated.id), updated);
            void queryClient.invalidateQueries({
                queryKey: candidateKeys.all,
                refetchType: 'all',
            });
        },
        onError: (err) => {
            toast.error(getApiError(err) || 'Failed to update candidate.');
        },
    });
}
