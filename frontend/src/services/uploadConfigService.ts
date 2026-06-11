import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export type ResumeUploadLimits = {
    maxResumeFileSizeMb: number;
    maxResumeFileBytes: number;
    maxResumeBulkFiles: number;
    maxResumeBulkTotalBytes: number;
    supportedResumeExtensions: string[];
};

type PublicUploadConfigApi = {
    uploads?: {
        max_resume_file_size_mb?: number;
        max_resume_file_bytes?: number;
        max_resume_bulk_files?: number;
        max_resume_bulk_total_bytes?: number;
        supported_resume_extensions?: string[];
    };
};

let cachedLimits: ResumeUploadLimits | null = null;

function mapUploadLimits(data: PublicUploadConfigApi): ResumeUploadLimits {
    const uploads = data.uploads;
    if (
        !uploads ||
        uploads.max_resume_file_size_mb == null ||
        uploads.max_resume_file_bytes == null ||
        uploads.max_resume_bulk_files == null ||
        uploads.max_resume_bulk_total_bytes == null
    ) {
        throw new Error('Upload limits missing from public config response');
    }
    return {
        maxResumeFileSizeMb: Number(uploads.max_resume_file_size_mb),
        maxResumeFileBytes: Number(uploads.max_resume_file_bytes),
        maxResumeBulkFiles: Number(uploads.max_resume_bulk_files),
        maxResumeBulkTotalBytes: Number(uploads.max_resume_bulk_total_bytes),
        supportedResumeExtensions: uploads.supported_resume_extensions ?? [],
    };
}

export function getCachedResumeUploadLimits(): ResumeUploadLimits | null {
    return cachedLimits;
}

export async function fetchResumeUploadLimits(): Promise<ResumeUploadLimits> {
    const response = await apiClient.get(API_ROUTES.config.public, { timeout: 15_000 });
    const data = unwrapApiResponse<PublicUploadConfigApi>(response.data);
    const limits = mapUploadLimits(data);
    cachedLimits = limits;
    return limits;
}
