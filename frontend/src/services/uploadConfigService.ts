import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export type UploadLimits = {
    maxResumeFileSizeMb: number;
    maxResumeFileBytes: number;
    maxResumeBulkFiles: number;
    maxResumeBulkTotalBytes: number;
    supportedResumeExtensions: string[];
    maxJdFileSizeMb: number;
    maxJdFileBytes: number;
};

/** @deprecated Use UploadLimits */
export type ResumeUploadLimits = UploadLimits;

type PublicUploadConfigApi = {
    uploads?: {
        max_resume_file_size_mb?: number;
        max_resume_file_bytes?: number;
        max_resume_bulk_files?: number;
        max_resume_bulk_total_bytes?: number;
        supported_resume_extensions?: string[];
        max_jd_file_size_mb?: number;
        max_jd_file_bytes?: number;
    };
};

let cachedLimits: UploadLimits | null = null;

function mapUploadLimits(data: PublicUploadConfigApi): UploadLimits {
    const uploads = data.uploads;
    if (
        !uploads ||
        uploads.max_resume_file_size_mb == null ||
        uploads.max_resume_file_bytes == null ||
        uploads.max_resume_bulk_files == null ||
        uploads.max_resume_bulk_total_bytes == null ||
        uploads.max_jd_file_size_mb == null ||
        uploads.max_jd_file_bytes == null
    ) {
        throw new Error('Upload limits missing from public config response');
    }
    return {
        maxResumeFileSizeMb: Number(uploads.max_resume_file_size_mb),
        maxResumeFileBytes: Number(uploads.max_resume_file_bytes),
        maxResumeBulkFiles: Number(uploads.max_resume_bulk_files),
        maxResumeBulkTotalBytes: Number(uploads.max_resume_bulk_total_bytes),
        supportedResumeExtensions: uploads.supported_resume_extensions ?? [],
        maxJdFileSizeMb: Number(uploads.max_jd_file_size_mb),
        maxJdFileBytes: Number(uploads.max_jd_file_bytes),
    };
}

export function getCachedUploadLimits(): UploadLimits | null {
    return cachedLimits;
}

/** @deprecated Use getCachedUploadLimits */
export function getCachedResumeUploadLimits(): UploadLimits | null {
    return cachedLimits;
}

export async function fetchUploadLimits(): Promise<UploadLimits> {
    const response = await apiClient.get(API_ROUTES.config.public, { timeout: 15_000 });
    const data = unwrapApiResponse<PublicUploadConfigApi>(response.data);
    const limits = mapUploadLimits(data);
    cachedLimits = limits;
    return limits;
}

/** @deprecated Use fetchUploadLimits */
export async function fetchResumeUploadLimits(): Promise<UploadLimits> {
    return fetchUploadLimits();
}
