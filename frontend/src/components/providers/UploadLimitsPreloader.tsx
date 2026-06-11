'use client';

import { useResumeUploadLimits } from '@/hooks/useResumeUploadLimits';

/** Warms the React Query cache for resume upload limits on dashboard mount. */
export function UploadLimitsPreloader() {
    useResumeUploadLimits();
    return null;
}
