import type { PrintPageConfig } from '@/shared/print/types';

export const BASE_PRINT_STYLES = `
html, body {
    margin: 0;
    padding: 0;
    background: #fff;
    color: #111827;
    font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

table {
    border-collapse: collapse;
    width: 100%;
}

td, th {
    overflow-wrap: anywhere;
    word-break: break-word;
    vertical-align: top;
}

.print-avoid-break {
    break-inside: avoid;
    page-break-inside: avoid;
}

.print-footer-fixed {
    margin-top: 16px;
    padding-top: 8px;
    border-top: 1px solid #e5e7eb;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 9pt;
    color: #6b7280;
}

@media print {
    .print-footer-fixed {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        margin-top: 0;
        border-top: none;
        padding: 0 14mm;
    }

    .print-page-number::after {
        content: 'Page ' counter(page);
    }
}
`;

export function buildPageRule(page?: PrintPageConfig): string {
    if (!page) return '';

    const size = page.size ?? 'A4';
    const orientation = page.orientation ?? 'portrait';
    const margins = page.marginMm;
    let marginValue = '12mm';

    if (margins) {
        const top = margins.top ?? 12;
        const right = margins.right ?? 14;
        const bottom = margins.bottom ?? 18;
        const left = margins.left ?? margins.right ?? 14;

        if (top === right && right === bottom && bottom === left) {
            marginValue = `${top}mm`;
        } else if (top === bottom && right === left) {
            marginValue = `${top}mm ${right}mm`;
        } else {
            marginValue = `${top}mm ${right}mm ${bottom}mm ${left}mm`;
        }
    }

    return `@page {
    size: ${size} ${orientation};
    margin: ${marginValue};
}`;
}

export function composePrintStyles(page: PrintPageConfig | undefined, domainStyles: string): string {
    return [buildPageRule(page), BASE_PRINT_STYLES, domainStyles].filter(Boolean).join('\n');
}
