import DOMPurify from 'dompurify';

/**
 * Sanitize user-controlled or parser-produced rich HTML before rendering it in
 * the dashboard or preview windows.
 */
export function sanitizeRichHtml(html: string): string {
    return DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
    });
}
