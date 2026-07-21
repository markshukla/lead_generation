import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/apiBaseUrl', () => ({
    resolveApiBaseUrl: () => 'https://app.example.com/api',
}));

import { resolveDocumentLink } from '@/modules/candidates/utils/documentLink';

describe('resolveDocumentLink', () => {
    it('prefers savedAbsoluteUrl over expiring presigned savedHref', () => {
        const presigned =
            'https://bucket.s3.amazonaws.com/jd_descriptions/abc_pasted-job-description.txt?X-Amz-Expires=3600';
        const apiPath = '/jobs/job-descriptions/42/jd-file/';

        const link = resolveDocumentLink({
            href: presigned,
            absoluteUrl: apiPath,
        });

        expect(link).not.toBeNull();
        expect(link!.absoluteUrl).toBe('https://app.example.com/api/jobs/job-descriptions/42/jd-file/');
        expect(link!.absoluteUrl).not.toContain('s3.amazonaws.com');
    });
});
