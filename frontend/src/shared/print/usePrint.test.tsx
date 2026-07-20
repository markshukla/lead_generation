import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePrint } from '@/shared/print/usePrint';

vi.mock('@/shared/print/printIframe', () => ({
    printHtmlDocument: vi.fn().mockResolvedValue(undefined),
}));

import { printHtmlDocument } from '@/shared/print/printIframe';

describe('usePrint', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('prints resolved body HTML and tracks loading state', async () => {
        const onError = vi.fn();
        const { result } = renderHook(() =>
            usePrint({
                getBodyHtml: () => '<article>Report</article>',
                title: 'Report',
                styles: '.report {}',
                onError,
            }),
        );

        expect(result.current.printing).toBe(false);

        await act(async () => {
            await result.current.print();
        });

        expect(printHtmlDocument).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'Report',
                bodyHtml: '<article>Report</article>',
                styles: '.report {}',
            }),
        );
        expect(result.current.printing).toBe(false);
        expect(onError).not.toHaveBeenCalled();
    });

    it('awaits async body HTML providers', async () => {
        const onError = vi.fn();
        const { result } = renderHook(() =>
            usePrint({
                getBodyHtml: async () => '<article>Async report</article>',
                title: 'Report',
                onError,
            }),
        );

        await act(async () => {
            await result.current.print();
        });

        expect(printHtmlDocument).toHaveBeenCalledWith(
            expect.objectContaining({
                bodyHtml: '<article>Async report</article>',
            }),
        );
        expect(onError).not.toHaveBeenCalled();
    });

    it('reports error when body HTML is missing', async () => {
        const onError = vi.fn();
        const { result } = renderHook(() =>
            usePrint({
                getBodyHtml: () => null,
                title: 'Report',
                onError,
            }),
        );

        await act(async () => {
            await result.current.print();
        });

        expect(printHtmlDocument).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(result.current.error?.message).toBe('Unable to prepare print preview.');
    });
});
