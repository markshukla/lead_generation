import { describe, expect, it } from 'vitest';
import {
    normalizeJobReferLink,
    validateJobReferLinksList,
} from '@/modules/jobs/validation/jobReferLinkValidation';

describe('job refer link validation', () => {
    it('normalizes bare domains to https URLs', () => {
        expect(normalizeJobReferLink('jobs.example.com/apply')).toBe('https://jobs.example.com/apply');
    });

    it('rejects unsupported schemes', () => {
        expect(() => normalizeJobReferLink('javascript:alert(1)')).toThrow(/Only http and https/i);
    });

    it('deduplicates equivalent URLs', () => {
        const normalized = validateJobReferLinksList([
            'https://Jobs.Example.com/apply/',
            'https://jobs.example.com/apply',
        ]);
        expect(normalized).toHaveLength(1);
    });

    it('rejects empty entries', () => {
        expect(() => validateJobReferLinksList(['   '])).toThrow(/empty/i);
    });
});
