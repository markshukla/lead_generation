import { getCachedUploadLimits, type UploadLimits } from '@/services/uploadConfigService';
import { isStorageConfigurationApiError } from '@/lib/apiUtils';

export const RESUME_ACCEPT =
    '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

export const RESUME_ACCEPT_LABEL = 'PDF, DOCX, or TXT';

export function isAcceptedResumeFile(file: File): boolean {
    const name = file.name.toLowerCase();
    const type = file.type.toLowerCase();
    return (
        name.endsWith('.pdf') ||
        name.endsWith('.docx') ||
        name.endsWith('.txt') ||
        type === 'application/pdf' ||
        type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        type === 'text/plain'
    );
}

export function formatResumeFileSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatResumeSizeLimitMb(mb: number): string {
    return mb === Math.trunc(mb) ? `${Math.trunc(mb)} MB` : `${mb} MB`;
}

export function resumeFileTooLargeMessage(
    fileSizeBytes: number,
    limits: Pick<UploadLimits, 'maxResumeFileSizeMb'>,
): string {
    return `This resume is ${formatResumeFileSize(fileSizeBytes)}. Maximum size is ${formatResumeSizeLimitMb(limits.maxResumeFileSizeMb)}.`;
}

export type ResumeSizeLimits = Pick<UploadLimits, 'maxResumeFileBytes' | 'maxResumeFileSizeMb'>;

/** Fallback when public upload config has not loaded yet (matches backend default). */
export const DEFAULT_MAX_RESUME_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_RESUME_FILE_SIZE_MB = 10;

export function effectiveMaxResumeFileBytes(
    limits?: ResumeSizeLimits | null,
): number {
    if (limits?.maxResumeFileBytes && limits.maxResumeFileBytes > 0) {
        return limits.maxResumeFileBytes;
    }
    const cached = getCachedUploadLimits();
    if (cached?.maxResumeFileBytes && cached.maxResumeFileBytes > 0) {
        return cached.maxResumeFileBytes;
    }
    return DEFAULT_MAX_RESUME_FILE_BYTES;
}

export function isFileWithinResumeUploadLimit(
    file: File | null | undefined,
    limits?: ResumeSizeLimits | null,
): boolean {
    if (!file || file.size <= 0) return false;
    return file.size <= effectiveMaxResumeFileBytes(limits);
}

export function resumeUploadTooLargeApiMessage(limits?: ResumeSizeLimits | null): string {
    const resolved = limits ?? getCachedUploadLimits();
    if (resolved?.maxResumeFileSizeMb) {
        return `This file is too large to upload. Maximum resume size is ${formatResumeSizeLimitMb(resolved.maxResumeFileSizeMb)}.`;
    }
    return `This file is too large to upload. Maximum resume size is ${formatResumeSizeLimitMb(DEFAULT_MAX_RESUME_FILE_SIZE_MB)}.`;
}

export function isGenericResumeTooLargeApiMessage(message: string): boolean {
    return /too large to upload/i.test(message) && /maximum resume size/i.test(message);
}

function resumeUploadRejectedDespiteSmallFileMessage(file: File): string {
    return `Upload was rejected by the server even though your file is ${formatResumeFileSize(file.size)}. This is usually a proxy or server configuration issue — not your file size.`;
}

export function validateResumeFileSize(
    file: File,
    limits: Pick<UploadLimits, 'maxResumeFileBytes' | 'maxResumeFileSizeMb'> | undefined,
): string | null {
    if (!limits) return null;
    if (file.size <= limits.maxResumeFileBytes) return null;
    return resumeFileTooLargeMessage(file.size, limits);
}

export function filterResumeFilesWithinLimit(
    files: File[],
    limits: Pick<UploadLimits, 'maxResumeFileBytes' | 'maxResumeFileSizeMb'> | undefined,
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

type UploadErrorLike = {
    response?: { status?: number; data?: unknown };
};

/**
 * User-facing upload failure message. When the client already validated size but the
 * server/proxy returned HTTP 413, avoid falsely blaming a 10 MB resume limit.
 */
export function resolveResumeUploadErrorMessage(
    err: unknown,
    options?: {
        file?: File | null;
        limits?: ResumeSizeLimits | null;
        getApiError?: (err: unknown) => string;
    },
): string {
    const file = options?.file;
    const limits = options?.limits;
    const status = (err as UploadErrorLike)?.response?.status;
    const readApiError = options?.getApiError;
    const fileWithinLimit = isFileWithinResumeUploadLimit(file, limits);

    if (isStorageConfigurationApiError(err) && readApiError) {
        return readApiError(err);
    }

    if (status === 413 && fileWithinLimit && file) {
        return resumeUploadRejectedDespiteSmallFileMessage(file);
    }

    if (readApiError) {
        const apiMessage = readApiError(err);
        if (fileWithinLimit && file && isGenericResumeTooLargeApiMessage(apiMessage)) {
            return resumeUploadRejectedDespiteSmallFileMessage(file);
        }
        return apiMessage;
    }

    if (status === 413) {
        return resumeUploadTooLargeApiMessage(limits ?? getCachedUploadLimits());
    }

    return 'Failed to upload resume. Please try again.';
}
