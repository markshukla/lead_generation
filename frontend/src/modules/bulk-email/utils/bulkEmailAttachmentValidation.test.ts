import { describe, expect, it } from 'vitest';
import {
    buildAcceptAttribute,
    validateCustomAttachmentFile,
} from '@/modules/bulk-email/utils/bulkEmailAttachmentValidation';
import type { BulkEmailUploadConfig, CustomBulkEmailAttachment } from '@/modules/bulk-email/types';

const config: BulkEmailUploadConfig = {
    max_file_size_mb: 10,
    max_total_size_mb: 25,
    max_file_size_bytes: 10 * 1024 * 1024,
    max_total_size_bytes: 25 * 1024 * 1024,
    allowed_extensions: ['pdf', 'docx', 'zip'],
};

function makeFile(name: string, size: number, type = 'application/pdf'): File {
    return new File([new Uint8Array(size)], name, { type });
}

describe('bulk email attachment validation', () => {
    it('rejects disallowed extensions', () => {
        const result = validateCustomAttachmentFile(makeFile('bad.exe', 100), config, []);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.message).toBe('This file type is not allowed.');
    });

    it('rejects oversized files', () => {
        const result = validateCustomAttachmentFile(makeFile('big.pdf', config.max_file_size_bytes + 1), config, []);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.message).toBe('Maximum file size is 10 MB.');
    });

    it('rejects duplicate filenames', () => {
        const existing: CustomBulkEmailAttachment[] = [
            {
                localKey: '1',
                id: 1,
                filename: 'Resume.pdf',
                sizeBytes: 1000,
                contentType: 'application/pdf',
            },
        ];
        const result = validateCustomAttachmentFile(makeFile('resume.pdf', 1000), config, existing);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.message).toBe('Duplicate filenames are not allowed.');
    });

    it('rejects total size exceeded', () => {
        const existing: CustomBulkEmailAttachment[] = [
            {
                localKey: '1',
                id: 1,
                filename: 'one.pdf',
                sizeBytes: 20 * 1024 * 1024,
                contentType: 'application/pdf',
            },
        ];
        const result = validateCustomAttachmentFile(makeFile('two.pdf', 6 * 1024 * 1024), config, existing);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.message).toBe('Total attachment size cannot exceed 25 MB.');
    });

    it('builds accept attribute from backend config', () => {
        expect(buildAcceptAttribute(config)).toBe('.pdf,.docx,.zip');
    });
});
