import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/candidates/utils/documentLink', () => ({
    getApiBaseUrl: () => 'https://app.example.com',
    resolveDocumentHref: (href: string) => href,
    triggerBrowserDownload: vi.fn(),
}));

import {
    documentPreviewKind,
    escapeHtml,
    fileToPdfPreviewBlob,
    isApiHostedDocumentUrl,
    wrapDocumentPreviewHtmlDocument,
} from '@/modules/candidates/utils/documentPreview';

describe('document preview helpers', () => {
    it('detects API-hosted document URLs', () => {
        expect(isApiHostedDocumentUrl('https://app.example.com/api/candidates/1/resume/')).toBe(true);
        expect(isApiHostedDocumentUrl('https://cdn.example.com/file.pdf')).toBe(false);
    });

    it('classifies PDF, DOCX, and TXT files', () => {
        expect(documentPreviewKind(new File(['%PDF'], 'resume.pdf', { type: 'application/pdf' }), null)).toBe('pdf');
        expect(
            documentPreviewKind(
                new File(['doc'], 'resume.docx', {
                    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                }),
                null,
            ),
        ).toBe('docx');
        expect(documentPreviewKind(new File(['hello'], 'notes.txt', { type: 'text/plain' }), null)).toBe('txt');
    });

    it('builds blob preview for uploaded PDF files', () => {
        const blob = fileToPdfPreviewBlob(new File(['%PDF-1.4'], 'resume.pdf', { type: 'application/pdf' }));
        expect(blob.type).toBe('application/pdf');
    });

    it('wraps preview HTML with escaped download metadata', () => {
        const html = wrapDocumentPreviewHtmlDocument('<p>Hello</p>', {
            href: 'https://example.com/doc.pdf',
            filename: 'doc<script>.pdf',
        });
        expect(html).toContain('&lt;script&gt;');
        expect(html).toContain('Download original file');
    });

    it('escapes HTML entities', () => {
        expect(escapeHtml(`Tom & "Jerry"`)).toBe('Tom &amp; &quot;Jerry&quot;');
    });
});
