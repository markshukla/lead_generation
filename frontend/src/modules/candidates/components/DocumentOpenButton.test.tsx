import { DocumentFetchError } from '@/lib/apiUtils';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const { openDocumentInNewTab, openSavedDocumentInNewTab, openDocumentPreviewPlaceholder } = vi.hoisted(() => ({
    openDocumentInNewTab: vi.fn(),
    openSavedDocumentInNewTab: vi.fn(),
    openDocumentPreviewPlaceholder: vi.fn(),
}));

vi.mock('@/modules/candidates/utils/documentPreview', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/modules/candidates/utils/documentPreview')>();
    return {
        ...actual,
        openDocumentInNewTab,
        openSavedDocumentInNewTab,
        openDocumentPreviewPlaceholder,
        isApiHostedDocumentUrl: (url: string) => url.includes('/api/'),
        documentPreviewRequiresAsyncFetch: () => true,
    };
});

vi.mock('@/modules/candidates/utils/documentLink', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/modules/candidates/utils/documentLink')>();
    return {
        ...actual,
        resolveMediaUrl: (href: string) => `https://app.example.com/api${href}`,
        getDocumentLinkState: (href: string | null | undefined) => {
            if (!href) return { status: 'missing' as const, link: null };
            return {
                status: 'ready' as const,
                link: { href, absoluteUrl: href },
            };
        },
    };
});

import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

describe('DocumentOpenButton JD integration', () => {
    beforeEach(() => {
        openDocumentInNewTab.mockReset();
        openDocumentInNewTab.mockResolvedValue(undefined);
        openSavedDocumentInNewTab.mockReset();
        openSavedDocumentInNewTab.mockResolvedValue(undefined);
        openDocumentPreviewPlaceholder.mockReset();
        openDocumentPreviewPlaceholder.mockReturnValue({
            closed: false,
            close: vi.fn(),
            location: { replace: vi.fn() },
        } as unknown as Window);
    });

    afterEach(() => {
        cleanup();
    });

    it('uses authenticated jd-file endpoint for preview fetch when previewFetchHref is set', async () => {
        const presigned =
            'https://techbeamleadgeneration.s3.amazonaws.com/jd_descriptions/pasted-job-description.txt?X-Amz-Expires=3600';

        render(
            <DocumentOpenButton
                href={presigned}
                savedHref={presigned}
                previewFetchHref="/jobs/job-descriptions/99/jd-file/"
                title="Open job description"
            >
                Open
            </DocumentOpenButton>,
        );

        fireEvent.click(screen.getByTitle('Open job description'));
        await vi.waitFor(() => {
            expect(openDocumentInNewTab).toHaveBeenCalledWith({
                file: null,
                savedHref: presigned,
                savedAbsoluteUrl: 'https://app.example.com/api/jobs/job-descriptions/99/jd-file/',
                prepareDownloadInPreviewTab: false,
                previewWindow: expect.any(Object),
            });
        });
        expect(openSavedDocumentInNewTab).not.toHaveBeenCalled();
    });

    it('forwards JD-only preview download preparation when requested', async () => {
        const presigned =
            'https://techbeamleadgeneration.s3.amazonaws.com/jd_descriptions/pasted-job-description.txt?X-Amz-Expires=3600';

        render(
            <DocumentOpenButton
                href={presigned}
                savedHref={presigned}
                previewFetchHref="/jobs/job-descriptions/99/jd-file/"
                prepareDownloadInPreviewTab
                title="Open job description"
            >
                Open
            </DocumentOpenButton>,
        );

        fireEvent.click(screen.getByTitle('Open job description'));
        await vi.waitFor(() => {
            expect(openDocumentInNewTab).toHaveBeenCalledWith({
                file: null,
                savedHref: presigned,
                savedAbsoluteUrl: 'https://app.example.com/api/jobs/job-descriptions/99/jd-file/',
                prepareDownloadInPreviewTab: true,
                previewWindow: expect.any(Object),
            });
        });
    });

    it('does not fall back to presigned S3 URL when authenticated fetch fails', async () => {
        const presigned =
            'https://techbeamleadgeneration.s3.amazonaws.com/jd_descriptions/pasted-job-description.txt?X-Amz-Expires=3600';
        openDocumentInNewTab.mockRejectedValueOnce(
            new DocumentFetchError('Job description file no longer exists in storage.', 404, {
                success: false,
                error: {
                    code: 'NOT_FOUND',
                    message: 'Job description file no longer exists in storage.',
                },
            }),
        );
        const onUnavailable = vi.fn();

        render(
            <DocumentOpenButton
                href={presigned}
                savedHref={presigned}
                previewFetchHref="/jobs/job-descriptions/99/jd-file/"
                title="Open job description"
                resourceName="job description"
                onUnavailable={onUnavailable}
            >
                Open
            </DocumentOpenButton>,
        );

        fireEvent.click(screen.getByTitle('Open job description'));
        await vi.waitFor(() => {
            expect(onUnavailable).toHaveBeenCalledWith(
                'Job description file no longer exists in storage.',
            );
        });
        expect(openSavedDocumentInNewTab).not.toHaveBeenCalled();
    });
});
