import { buildHtmlDocument } from '@/shared/html/buildHtmlDocument';
import { composePrintStyles } from '@/shared/print/printStyles';
import type { PrintHtmlDocumentOptions } from '@/shared/print/types';

export function buildPrintHtmlDocument(options: PrintHtmlDocumentOptions): string {
    const styles = composePrintStyles(options.page, options.styles ?? '');
    return buildHtmlDocument({
        title: options.title,
        bodyHtml: options.bodyHtml,
        styles,
        lang: options.lang,
    });
}
