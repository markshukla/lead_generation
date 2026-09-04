import { describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        loading: vi.fn(() => 'toast-id'),
        dismiss: vi.fn(),
    },
}));

vi.mock('@/modules/candidates/utils/documentLink', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/modules/candidates/utils/documentLink')>();
    return {
        ...actual,
        getApiBaseUrl: () => 'https://app.example.com',
        resolveDocumentHref: (href: string) => href,
        triggerBrowserDownload: vi.fn(),
    };
});

import {
    createDownloadActionFromBytes,
    documentPreviewKind,
    escapeHtml,
    fetchDocumentArrayBuffer,
    fileToPdfPreviewBlob,
    isApiHostedDocumentUrl,
    resolveSavedDocumentFilename,
    wrapDocumentPreviewHtmlDocument,
} from '@/modules/candidates/utils/documentPreview';
import { DocumentFetchError } from '@/lib/apiUtils';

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

    it('sanitizes unsafe preview body markup before wrapping it', () => {
        const html = wrapDocumentPreviewHtmlDocument('<p>Hello</p><script>alert(1)</script>');

        expect(html).toContain('<p>Hello</p>');
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).not.toContain('alert(1)');
    });

    it('uses explicit filename when provided to createDownloadActionFromBytes', () => {
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('hello').buffer,
            'https://bucket.s3.amazonaws.com/uuid-only-key?sig=abc',
            null,
            { filename: '2026-09-01-John-Doe.pdf' },
        );
        expect(action.filename).toBe('2026-09-01-John-Doe.pdf');
        expect(action.previewSourceMime).toBeUndefined();
    });

    it('prefers Content-Disposition over presigned URL basename', () => {
        const filename = resolveSavedDocumentFilename(
            'https://app.example.com/api/candidates/1/resume-file/',
            'https://bucket.s3.amazonaws.com/resumes/a1b2c3d4_jane.pdf?sig=abc',
            'inline; filename="2026-09-01-John-Doe.pdf"',
        );
        expect(filename).toBe('2026-09-01-John-Doe.pdf');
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
        const html = wrapDocumentPreviewHtmlDocument(
            '<pre>JD body</pre>',
            action,
            'doc-preview-feedback-channel',
        );
        expect(action.preparedInPreviewTab).toBe(true);
        expect(action.previewSourceBase64).toBeTruthy();
        expect(action.previewSourceMime).toBe('text/plain');
        expect(html).toContain('data-download-bytes="');
        expect(html).toContain('data-download-mime="text/plain"');
        expect(html).toContain('addEventListener(\'click\'');
        expect(html).toContain('showSaveFilePicker');
        expect(html).toContain('download-start');
        expect(html).toContain('download-success');
        expect(html).toContain('confirmed');
        expect(html).toContain('download-error');
        expect(html).toContain('download-cancelled');
        expect(html).toContain('isSaving');
        expect(html).toContain('doc-preview-feedback-channel');
        expect(html).toContain('id="doc-download-status"');
        expect(html).toContain('reportDownloadStart');
        expect(html).toContain('Download successful');
        expect(html).toContain('Download started successfully');
    });

    it('can prepare PDF JD download bytes inside the preview tab when requested', () => {
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('%PDF-1.4 test').buffer,
            'https://techbeamleadgeneration.s3.amazonaws.com/jd_descriptions/spec.pdf?X-Amz-Expires=3600',
            null,
            { prepareInPreviewTab: true },
        );
        const html = wrapDocumentPreviewHtmlDocument(
            '<iframe></iframe>',
            action,
            'doc-preview-feedback-channel',
        );
        expect(action.preparedInPreviewTab).toBe(true);
        expect(action.previewSourceMime).toBe('application/pdf');
        expect(html).toContain('data-download-bytes="');
        expect(html).toContain('data-download-mime="application/pdf"');
        expect(html).toContain('download-start');
        expect(html).toContain('download-success');
        expect(html).toContain('confirmed');
        expect(html).toContain('download-error');
        expect(html).toContain('isSaving');
        expect(html).toContain('id="doc-download-status"');
        expect(html).toContain('reportDownloadSuccess');
    });

    it('omits prepared download script when feedback channel is missing', () => {
        const action = createDownloadActionFromBytes(
            new TextEncoder().encode('JD body').buffer,
            null,
            null,
            { prepareInPreviewTab: true },
        );
        const html = wrapDocumentPreviewHtmlDocument('<pre>JD body</pre>', action);
        expect(html).not.toContain('download-success');
        expect(html).not.toContain('BroadcastChannel');
    });

    it('escapes HTML entities', () => {
        expect(escapeHtml(`Tom & "Jerry"`)).toBe('Tom &amp; &quot;Jerry&quot;');
    });

    it('throws DocumentFetchError with backend message on failed API document fetch', async () => {
        vi.stubGlobal('localStorage', {
            getItem: vi.fn(() => null),
        });
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({
                ok: false,
                status: 404,
                headers: {
                    get: (name: string) => (name === 'Content-Type' ? 'application/json' : null),
                },
                json: async () => ({
                    success: false,
                    error: {
                        code: 'NOT_FOUND',
                        message: 'Job description file no longer exists in storage.',
                    },
                }),
            }),
        );

        await expect(
            fetchDocumentArrayBuffer('https://app.example.com/api/jobs/job-descriptions/1/jd-file/'),
        ).rejects.toMatchObject({
            name: 'DocumentFetchError',
            status: 404,
            message: 'Job description file no longer exists in storage.',
        } satisfies Partial<DocumentFetchError>);

        vi.unstubAllGlobals();
    });
});
