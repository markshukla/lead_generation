/** Print layout rules shared by @media print and off-screen height measurement. */
export const SHORTLIST_REPORT_PRINT_SHEET_RULES = `
    .shortlist-report-sheet,
    .shortlist-report-sheet * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }

    .shortlist-report-sheet {
        font-size: 8pt;
        line-height: 1.25;
        padding-bottom: 0;
        overflow: visible;
        height: auto;
    }

    .shortlist-report-header {
        margin-bottom: 6px;
        padding-bottom: 5px;
    }

    .shortlist-report-title-row {
        margin-bottom: 5px;
        gap: 6px;
    }

    .shortlist-report-title-icon {
        width: 22px;
        height: 22px;
        border-radius: 4px;
    }

    .shortlist-report-title-icon-svg {
        width: 12px;
        height: 12px;
    }

    .shortlist-report-title {
        font-size: 12pt;
    }

    .shortlist-report-meta {
        gap: 3px 14px;
        padding: 5px 8px;
        border-radius: 4px;
    }

    .shortlist-report-meta dt {
        font-size: 6pt;
    }

    .shortlist-report-meta dd {
        font-size: 7.5pt;
    }

    .shortlist-report-meta-icon {
        width: 9px;
        height: 9px;
    }

    .shortlist-report-insights {
        grid-template-columns: minmax(0, 1fr) 185px;
        gap: 6px;
        margin-bottom: 6px;
        break-inside: avoid;
        page-break-inside: avoid;
    }

    .shortlist-report-kpi-grid {
        grid-template-columns: repeat(auto-fit, minmax(58px, 1fr));
        gap: 3px;
    }

    .shortlist-report-kpi-card {
        padding: 3px 4px;
        gap: 3px;
        border-radius: 4px;
        box-shadow: none;
        flex-direction: column;
        align-items: flex-start;
    }

    .shortlist-report-kpi-icon {
        width: 14px;
        height: 14px;
        border-radius: 3px;
    }

    .shortlist-report-kpi-icon-svg {
        width: 8px;
        height: 8px;
    }

    .shortlist-report-kpi-count {
        font-size: 9pt;
    }

    .shortlist-report-kpi-label {
        font-size: 5pt;
        margin-top: 0;
    }

    .shortlist-report-coordinator-section {
        padding: 5px 7px;
        border-radius: 4px;
    }

    .shortlist-report-section-title,
    .shortlist-report-section-title--table {
        margin-bottom: 3px;
        font-size: 6pt;
    }

    .shortlist-report-coordinator-item {
        padding: 1px 0;
        font-size: 7pt;
    }

    .shortlist-report-coordinator-avatar {
        width: 14px;
        height: 14px;
    }

    .shortlist-report-coordinator-avatar-icon {
        width: 8px;
        height: 8px;
    }

    .shortlist-report-coordinator-count {
        font-size: 6pt;
        padding: 0 4px;
        min-width: 16px;
    }

    .shortlist-report-candidates {
        break-inside: auto;
        page-break-inside: auto;
    }

    .shortlist-report-table-wrap {
        overflow: visible;
        max-height: none;
        box-shadow: none;
        border-radius: 4px;
    }

    .shortlist-report-table {
        font-size: 7pt;
    }

    .shortlist-report-table thead th {
        padding: 3px 6px;
        font-size: 6pt;
    }

    .shortlist-report-table tbody td {
        padding: 2px 6px;
        font-size: 7pt;
    }

    .shortlist-report-status-chip {
        font-size: 6pt;
        padding: 1px 5px 1px 4px;
    }

    .shortlist-report-status-chip-dot {
        width: 4px;
        height: 4px;
    }

    .shortlist-report-sheet--preview .shortlist-report-table thead th {
        position: static;
        box-shadow: none;
    }

    .shortlist-report-sheet--preview .shortlist-report-kpi-card:hover {
        transform: none;
    }

    .shortlist-report-table tbody tr {
        break-inside: avoid;
        page-break-inside: avoid;
    }

    .shortlist-report-table tbody td,
    .shortlist-report-table thead th {
        break-inside: avoid;
        page-break-inside: avoid;
    }

    .shortlist-report-footer,
    .shortlist-report-footer--print-page {
        margin-top: 6px !important;
        padding-top: 4px !important;
        border-top: 1px solid #e2e8f0 !important;
        position: static !important;
        display: flex !important;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        break-inside: avoid;
        page-break-inside: avoid;
    }

    .shortlist-report-footer-meta {
        font-size: 6.5pt;
        gap: 2px 10px;
    }

    .shortlist-report-page-indicator {
        font-size: 6.5pt;
    }

    .shortlist-report-footer.print-footer-fixed {
        position: static !important;
        margin-top: 6px !important;
        padding-top: 4px !important;
        border-top: 1px solid #e2e8f0 !important;
    }
`;

export function scopeCssSelectors(css: string, scope: string): string {
    return css.replace(/(^|\n)(\s*)([^{/\n][^{]*)\{/g, (match, prefix, indent, selectors) => {
        const trimmed = selectors.trim();
        if (!trimmed || trimmed.startsWith('@')) {
            return match;
        }

        const scoped = trimmed
            .split(',')
            .map((part: string) => `${scope} ${part.trim()}`)
            .join(', ');
        return `${prefix}${indent}${scoped} {`;
    });
}

export function buildShortlistReportMeasureStyles(contentWidthMm: number): string {
    return `
.shortlist-report-print-measure-root {
    position: fixed;
    left: -10000px;
    top: 0;
    width: ${contentWidthMm}mm;
    visibility: hidden;
    pointer-events: none;
    box-sizing: border-box;
}

${scopeCssSelectors(SHORTLIST_REPORT_PRINT_SHEET_RULES, '.shortlist-report-print-measure-root')}
`;
}
