import { describe, expect, it } from 'vitest';
import { sanitizeRichHtml } from '@/shared/html/sanitizeRichHtml';

describe('sanitizeRichHtml', () => {
    it('removes script tags while preserving safe formatting', () => {
        const html = sanitizeRichHtml('<p>Hello</p><script>alert(1)</script><strong>World</strong>');

        expect(html).toContain('<p>Hello</p>');
        expect(html).toContain('<strong>World</strong>');
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('alert(1)');
    });

    it('strips inline event handlers from rendered markup', () => {
        const html = sanitizeRichHtml('<img src="x" onerror="alert(1)"><a href="https://example.com">Link</a>');

        expect(html).toContain('<img');
        expect(html).not.toContain('onerror=');
        expect(html).toContain('href="https://example.com"');
    });
});
