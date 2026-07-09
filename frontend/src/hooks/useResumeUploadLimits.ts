'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchUploadLimits, type UploadLimits } from '@/services/uploadConfigService';

export const uploadLimitsQueryKey = ['public-config', 'upload-limits'] as const;

/** @deprecated Use uploadLimitsQueryKey */
export const resumeUploadLimitsQueryKey = uploadLimitsQueryKey;

export function useUploadLimits() {
    return useQuery<UploadLimits>({
        queryKey: uploadLimitsQueryKey,
        queryFn: fetchUploadLimits,
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        retry: 2,
    });
}

/** @deprecated Use useUploadLimits */
export function useResumeUploadLimits() {
    return useUploadLimits();
}
