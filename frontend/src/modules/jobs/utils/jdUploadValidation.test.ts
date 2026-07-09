import { describe, expect, it } from 'vitest';
import { validateJdFileSize } from '@/modules/jobs/utils/jdUploadValidation';

describe('JD upload validation', () => {
    it('accepts files within the configured limit', () => {
        const file = new File(['hello'], 'jd.txt', { type: 'text/plain' });
        Object.defineProperty(file, 'size', { value: 1024 });
        expect(validateJdFileSize(file, { maxJdFileBytes: 2048, maxJdFileSizeMb: 2 })).toBeNull();
    });

    it('returns a readable error for oversized files', () => {
        const file = new File(['x'.repeat(2048)], 'large.pdf', { type: 'application/pdf' });
        Object.defineProperty(file, 'size', { value: 2048 });
        const message = validateJdFileSize(file, { maxJdFileBytes: 1024, maxJdFileSizeMb: 1 });
        expect(message).toMatch(/Maximum size is 1 MB/i);
    });
});
