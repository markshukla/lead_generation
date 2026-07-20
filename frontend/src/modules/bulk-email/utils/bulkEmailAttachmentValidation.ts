import type { BulkEmailUploadConfig, CustomBulkEmailAttachment } from '@/modules/bulk-email/types';

export type AttachmentValidationResult = { ok: true } | { ok: false; message: string };

function fileExtension(filename: string): string {
    const parts = filename.split('.');
    if (parts.length < 2) return '';
    return (parts.pop() || '').toLowerCase();
}

export function validateCustomAttachmentFile(
    file: File,
    config: BulkEmailUploadConfig,
    existing: CustomBulkEmailAttachment[],
): AttachmentValidationResult {
    const ext = fileExtension(file.name);
    if (!ext || !config.allowed_extensions.includes(ext)) {
        return { ok: false, message: 'This file type is not allowed.' };
    }

    if (file.size <= 0) {
        return { ok: false, message: 'File is empty.' };
    }

    if (file.size > config.max_file_size_bytes) {
        return { ok: false, message: `Maximum file size is ${config.max_file_size_mb} MB.` };
    }

    const normalizedName = file.name.trim().toLowerCase();
    if (existing.some((item) => item.filename.trim().toLowerCase() === normalizedName)) {
        return { ok: false, message: 'Duplicate filenames are not allowed.' };
    }

    const nextTotal =
        existing.reduce((sum, item) => sum + item.sizeBytes, 0) + file.size;
    if (nextTotal > config.max_total_size_bytes) {
        return {
            ok: false,
            message: `Total attachment size cannot exceed ${config.max_total_size_mb} MB.`,
        };
    }

    return { ok: true };
}

export function formatAttachmentSize(bytes: number): string {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    if (bytes >= 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${bytes} B`;
}

export function buildAcceptAttribute(config: BulkEmailUploadConfig): string {
    return config.allowed_extensions.map((ext) => `.${ext}`).join(',');
}
