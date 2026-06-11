'use client';

import { useQuery } from '@tanstack/react-query';
import {
    fetchResumeUploadLimits,
    type ResumeUploadLimits,
} from '@/services/uploadConfigService';

export const resumeUploadLimitsQueryKey = ['public-config', 'resume-upload-limits'] as const;

export function useResumeUploadLimits() {
    return useQuery<ResumeUploadLimits>({
        queryKey: resumeUploadLimitsQueryKey,
        queryFn: fetchResumeUploadLimits,
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        retry: 2,
    });
}
