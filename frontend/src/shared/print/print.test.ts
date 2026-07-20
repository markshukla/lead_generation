import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { buildPrintHtmlDocument } from '@/shared/print/printDocument';
import { printHtmlDocument } from '@/shared/print/printIframe';
import { buildPageRule, composePrintStyles } from '@/shared/print/printStyles';

describe('shared print styles', () => {
    it('buildPageRule supports A4 landscape margins', () => {
        expect(
            buildPageRule({
                size: 'A4',
                orientation: 'landscape',
                marginMm: { top: 12, right: 14, bottom: 18, left: 14 },
            }),
        ).toContain('size: A4 landscape');
        expect(
            buildPageRule({
                size: 'A4',
                orientation: 'landscape',
                marginMm: { top: 12, right: 14, bottom: 18, left: 14 },
            }),
        ).toContain('margin: 12mm 14mm 18mm');
    });

    it('composePrintStyles merges page, base, and domain styles', () => {
        const styles = composePrintStyles(
            { size: 'Letter', orientation: 'portrait' },
            '.invoice { color: red; }',
        );
        expect(styles).toContain('size: Letter portrait');
        expect(styles).toContain('.invoice { color: red; }');
        expect(styles).toContain('overflow-wrap: anywhere');
    });
});

describe('buildPrintHtmlDocument', () => {
    it('includes escaped title and composed styles', () => {
        const html = buildPrintHtmlDocument({
            title: 'Shortlist <Report>',
            bodyHtml: '<article>Report</article>',
            styles: '.shortlist-report-sheet { padding: 0; }',
            page: { size: 'A4', orientation: 'landscape' },
        });

        expect(html).toContain('<title>Shortlist &lt;Report&gt;</title>');
        expect(html).toContain('<article>Report</article>');
        expect(html).toContain('.shortlist-report-sheet { padding: 0; }');
        expect(html).toContain('size: A4 landscape');
    });
});

describe('printHtmlDocument', () => {
    const nativeCreateElement = Document.prototype.createElement;

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        document.body.innerHTML = '';
    });

    function mockIframeElement(): HTMLIFrameElement {
        const iframe = nativeCreateElement.call(document, 'iframe') as HTMLIFrameElement;
        return iframe;
    }

    it('creates iframe, writes document, prints, and cleans up', async () => {
        const printMock = vi.fn();
        const focusMock = vi.fn();

        class MockPrintWindow {
            focus = focusMock;
            print = printMock;
            addEventListener = vi.fn();
            removeEventListener = vi.fn();
        }

        vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
            if (tagName !== 'iframe') {
                return nativeCreateElement.call(document, tagName) as HTMLElement;
            }

            const iframe = mockIframeElement();
            const mockWindow = new MockPrintWindow();
            Object.defineProperty(iframe, 'contentWindow', {
                configurable: true,
                value: mockWindow,
            });
            Object.defineProperty(iframe, 'contentDocument', {
                configurable: true,
                get() {
                    return nativeCreateElement.call(document, 'html').ownerDocument;
                },
            });

            queueMicrotask(() => iframe.onload?.(new Event('load')));
            return iframe;
        });

        const promise = printHtmlDocument({
            title: 'Test Report',
            bodyHtml: '<p>Hello</p>',
            styles: '.report { color: black; }',
        });

        await vi.runAllTimersAsync();
        await promise;

        expect(printMock).toHaveBeenCalledTimes(1);
        expect(focusMock).toHaveBeenCalledTimes(1);
        expect(document.querySelector('iframe')).toBeNull();
    });

    it('resolves after timeout fallback when afterprint is unavailable', async () => {
        const printMock = vi.fn();

        class MockPrintWindow {
            focus = vi.fn();
            print = printMock;
            addEventListener = vi.fn();
            removeEventListener = vi.fn();
        }

        vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
            if (tagName !== 'iframe') {
                return nativeCreateElement.call(document, tagName) as HTMLElement;
            }

            const iframe = mockIframeElement();
            Object.defineProperty(iframe, 'contentWindow', {
                configurable: true,
                value: new MockPrintWindow(),
            });
            Object.defineProperty(iframe, 'contentDocument', {
                configurable: true,
                get() {
                    return nativeCreateElement.call(document, 'html').ownerDocument;
                },
            });
            queueMicrotask(() => iframe.onload?.(new Event('load')));
            return iframe;
        });

        const promise = printHtmlDocument({
            title: 'Fallback Report',
            bodyHtml: '<p>Fallback</p>',
            afterPrintFallbackMs: 500,
        });

        await vi.runAllTimersAsync();
        await promise;
        expect(printMock).toHaveBeenCalledTimes(1);
    });
});
