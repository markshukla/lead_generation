import { escapeHtml } from '@/shared/html/escapeHtml';

export type BuildHtmlDocumentOptions = {
    title: string;
    bodyHtml: string;
    styles: string;
    lang?: string;
};

export function buildHtmlDocument(options: BuildHtmlDocumentOptions): string {
    const lang = options.lang ?? 'en';
    return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(options.title)}</title>
<style>${options.styles}</style>
</head>
<body>${options.bodyHtml}</body>
</html>`;
}
