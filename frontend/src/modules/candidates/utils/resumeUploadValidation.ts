import { getCachedResumeUploadLimits, type ResumeUploadLimits } from '@/services/uploadConfigService';

export function formatResumeFileSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatResumeSizeLimitMb(mb: number): string {
    return mb === Math.trunc(mb) ? `${Math.trunc(mb)} MB` : `${mb} MB`;
}

export function resumeFileTooLargeMessage(
    fileSizeBytes: number,
    limits: Pick<ResumeUploadLimits, 'maxResumeFileSizeMb'>,
): string {
    return `This resume is ${formatResumeFileSize(fileSizeBytes)}. Maximum size is ${formatResumeSizeLimitMb(limits.maxResumeFileSizeMb)}.`;
}

export function resumeUploadTooLargeApiMessage(limits?: ResumeUploadLimits | null): string {
    const resolved = limits ?? getCachedResumeUploadLimits();
    if (resolved) {
        return `This file is too large to upload. Maximum resume size is ${formatResumeSizeLimitMb(resolved.maxResumeFileSizeMb)}.`;
    }
    return 'This file is too large to upload. Ask your admin to raise the server upload limit.';
}

export function validateResumeFileSize(
    file: File,
    limits: Pick<ResumeUploadLimits, 'maxResumeFileBytes' | 'maxResumeFileSizeMb'> | undefined,
): string | null {
    if (!limits) return null;
    if (file.size <= limits.maxResumeFileBytes) return null;
    return resumeFileTooLargeMessage(file.size, limits);
}

export function filterResumeFilesWithinLimit(
    files: File[],
    limits: Pick<ResumeUploadLimits, 'maxResumeFileBytes' | 'maxResumeFileSizeMb'> | undefined,
): { accepted: File[]; rejected: string[] } {
    const accepted: File[] = [];
    const rejected: string[] = [];
    for (const file of files) {
        const err = validateResumeFileSize(file, limits);
        if (err) rejected.push(`${file.name}: ${err}`);
        else accepted.push(file);
    }
    return { accepted, rejected };
}
