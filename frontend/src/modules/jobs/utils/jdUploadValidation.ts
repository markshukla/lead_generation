import { getCachedUploadLimits, type UploadLimits } from '@/services/uploadConfigService';
import {
    formatResumeFileSize,
    formatResumeSizeLimitMb,
} from '@/modules/candidates/utils/resumeUploadValidation';

export function jdFileTooLargeMessage(
    fileSizeBytes: number,
    limits: Pick<UploadLimits, 'maxJdFileSizeMb'>,
): string {
    return `This job description is ${formatResumeFileSize(fileSizeBytes)}. Maximum size is ${formatResumeSizeLimitMb(limits.maxJdFileSizeMb)}.`;
}

export function jdUploadTooLargeApiMessage(limits?: UploadLimits | null): string {
    const resolved = limits ?? getCachedUploadLimits();
    if (resolved) {
        return `This file is too large to upload. Maximum job description size is ${formatResumeSizeLimitMb(resolved.maxJdFileSizeMb)}.`;
    }
    return 'This file is too large to upload. Ask your admin to raise the server upload limit.';
}

export function validateJdFileSize(
    file: File,
    limits: Pick<UploadLimits, 'maxJdFileBytes' | 'maxJdFileSizeMb'> | undefined,
): string | null {
    if (!limits) return null;
    if (file.size <= limits.maxJdFileBytes) return null;
    return jdFileTooLargeMessage(file.size, limits);
}
