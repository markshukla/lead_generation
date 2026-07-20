import { describe, expect, it } from 'vitest';
import { buildHtmlDocument } from '@/shared/html/buildHtmlDocument';
import { escapeHtml } from '@/shared/html/escapeHtml';

describe('shared html helpers', () => {
    it('escapes HTML entities in text', () => {
        expect(escapeHtml(`Tom & "Jerry"`)).toBe('Tom &amp; &quot;Jerry&quot;');
    });

    it('buildHtmlDocument escapes title and wraps body', () => {
        const html = buildHtmlDocument({
            title: 'Report <script>',
            bodyHtml: '<article>Body</article>',
            styles: 'body { color: black; }',
            lang: 'en',
        });

        expect(html).toContain('<title>Report &lt;script&gt;</title>');
        expect(html).toContain('<article>Body</article>');
        expect(html).toContain('body { color: black; }');
        expect(html).toContain('<html lang="en">');
    });
});
