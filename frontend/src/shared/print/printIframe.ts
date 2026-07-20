import { buildPrintHtmlDocument } from '@/shared/print/printDocument';
import type { PrintHtmlDocumentOptions } from '@/shared/print/types';

const DEFAULT_IFRAME_TITLE = 'Print preview';
const DEFAULT_AFTER_PRINT_FALLBACK_MS = 2_000;

function waitForNextFrame(): Promise<void> {
    return new Promise((resolve) => {
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => resolve());
        });
    });
}

function createHiddenPrintIframe(title: string): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', title);
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    return iframe;
}

async function writeIframeDocument(iframe: HTMLIFrameElement, html: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        iframe.onload = () => resolve();
        iframe.onerror = () => reject(new Error('Unable to prepare print preview.'));
        document.body.appendChild(iframe);

        const doc = iframe.contentDocument;
        if (!doc) {
            reject(new Error('Unable to prepare print preview.'));
            return;
        }

        doc.open();
        doc.write(html);
        doc.close();
    });
}

function removeIframe(iframe: HTMLIFrameElement): void {
    window.setTimeout(() => {
        iframe.remove();
    }, 0);
}

async function invokePrintDialog(
    printWindow: Window,
    iframe: HTMLIFrameElement,
    afterPrintFallbackMs: number,
): Promise<void> {
    await waitForNextFrame();

    await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            printWindow.removeEventListener('afterprint', finish);
            removeIframe(iframe);
            resolve();
        };

        printWindow.addEventListener('afterprint', finish);
        window.setTimeout(finish, afterPrintFallbackMs);
        printWindow.focus();
        printWindow.print();
    });
}

/**
 * Prints HTML inside an isolated iframe so app chrome, modal overflow,
 * and visibility hacks cannot affect the browser print preview.
 */
export async function printHtmlDocument(options: PrintHtmlDocumentOptions): Promise<void> {
    if (typeof document === 'undefined') return;

    const iframe = createHiddenPrintIframe(options.iframeTitle ?? DEFAULT_IFRAME_TITLE);
    const html = buildPrintHtmlDocument(options);

    try {
        await writeIframeDocument(iframe, html);
    } catch (error) {
        removeIframe(iframe);
        throw error;
    }

    const printWindow = iframe.contentWindow;
    if (!printWindow) {
        removeIframe(iframe);
        throw new Error('Unable to prepare print preview.');
    }

    await invokePrintDialog(
        printWindow,
        iframe,
        options.afterPrintFallbackMs ?? DEFAULT_AFTER_PRINT_FALLBACK_MS,
    );
}
