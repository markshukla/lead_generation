import { describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/candidates/utils/documentLink', () => ({
    getApiBaseUrl: () => 'https://app.example.com',
    resolveDocumentHref: (href: string) => href,
    triggerBrowserDownload: vi.fn(),
}));

import {
    createDownloadActionFromBytes,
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
        expect(html).toContain('href="https://example.com/doc.pdf"');
    });

    it('builds download links from fetched bytes instead of expiring presigned URLs', () => {
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('hello').buffer,
            'https://bucket.s3.amazonaws.com/jd.txt?X-Amz-Expires=3600&X-Amz-Signature=abc',
            null,
        );
        expect(action.href.startsWith('blob:')).toBe(true);
        expect(action.filename).toBe('jd.txt');
        expect(action.blobUrl).toBe(action.href);
        expect(action.href).not.toContain('s3.amazonaws.com');
    });

    it('preserves filename and MIME type for fresh file uploads', () => {
        const file = new File(['Role summary'], 'pasted-job-description.txt', { type: 'text/plain' });
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('Role summary').buffer,
            null,
            file,
        );
        expect(action.href.startsWith('blob:')).toBe(true);
        expect(action.filename).toBe('pasted-job-description.txt');
        expect(action.blobUrl).toBeTruthy();
    });

    it('embeds blob download href in preview HTML, never presigned S3 URLs', () => {
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('JD body').buffer,
            'https://techbeamleadgeneration.s3.amazonaws.com/jd_descriptions/pasted-job-description.txt?X-Amz-Expires=3600',
            null,
        );
        const html = wrapDocumentPreviewHtmlDocument('<pre>JD body</pre>', action);
        expect(html).toContain('Download original file');
        expect(html).toContain('download=');
        expect(html).toContain('href="blob:');
        expect(html).not.toContain('s3.amazonaws.com');
        expect(html).not.toContain('X-Amz-Expires');
    });

    it('can prepare JD download bytes inside the preview tab when requested', () => {
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('JD body').buffer,
            'https://techbeamleadgeneration.s3.amazonaws.com/jd_descriptions/pasted-job-description.txt?X-Amz-Expires=3600',
            null,
            { prepareInPreviewTab: true },
        );
        const html = wrapDocumentPreviewHtmlDocument('<pre>JD body</pre>', action);
        expect(action.preparedInPreviewTab).toBe(true);
        expect(action.previewSourceBase64).toBeTruthy();
        expect(action.previewSourceMime).toBe('text/plain');
        expect(html).toContain('data-download-bytes="');
        expect(html).toContain('data-download-mime="text/plain"');
        expect(html).toContain('const binary = atob(base64)');
    });

    it('escapes HTML entities', () => {
        expect(escapeHtml(`Tom & "Jerry"`)).toBe('Tom &amp; &quot;Jerry&quot;');
    });
});
