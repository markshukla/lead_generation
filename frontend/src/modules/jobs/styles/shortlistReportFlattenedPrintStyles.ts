import { SHORTLIST_REPORT_PAGE_CONFIG, SHORTLIST_REPORT_STYLES } from '@/modules/jobs/styles/shortlistReportStyles';
import { SHORTLIST_REPORT_PRINT_SHEET_RULES } from '@/modules/jobs/styles/shortlistReportPrintSheetRules';
import { BASE_PRINT_STYLES, buildPageRule } from '@/shared/print/printStyles';

const MEDIA_PRINT_INDEX = SHORTLIST_REPORT_STYLES.indexOf('@media print');
const RESPONSIVE_INDEX = SHORTLIST_REPORT_STYLES.indexOf('@media (max-width: 900px)');

/** Screen/base rules from SHORTLIST_REPORT_STYLES (everything before responsive/print media). */
const SHORTLIST_REPORT_SCREEN_STYLES =
    MEDIA_PRINT_INDEX >= 0 ? SHORTLIST_REPORT_STYLES.slice(0, MEDIA_PRINT_INDEX).trim() : SHORTLIST_REPORT_STYLES;

const SHORTLIST_REPORT_SCREEN_STYLES_WITHOUT_RESPONSIVE =
    RESPONSIVE_INDEX >= 0
        ? SHORTLIST_REPORT_STYLES.slice(
              SHORTLIST_REPORT_STYLES.indexOf('.shortlist-report-sheet'),
              RESPONSIVE_INDEX,
          ).trim()
        : SHORTLIST_REPORT_SCREEN_STYLES;

const SHORTLIST_REPORT_FLATTENED_PRINT_STRUCTURE = `
html, body {
    height: auto !important;
    overflow: visible !important;
}

.shortlist-report-print-document {
    margin: 0;
    padding: 0;
}

.shortlist-report-print-page {
    box-sizing: border-box;
    overflow: visible;
}

.print-footer-fixed {
    position: static !important;
    margin-top: 6px !important;
    padding-top: 4px !important;
    border-top: 1px solid #e2e8f0 !important;
}
`;

/**
 * Styles applied unconditionally for off-screen measurement.
 * Mirrors the cascade used during printing: screen/base layout rules plus
 * the @media print overrides from SHORTLIST_REPORT_STYLES, flattened so they
 * apply while the measure iframe is still in screen media mode.
 */
export function buildShortlistReportFlattenedPrintStyles(): string {
    return [
        buildPageRule(SHORTLIST_REPORT_PAGE_CONFIG),
        BASE_PRINT_STYLES,
        SHORTLIST_REPORT_SCREEN_STYLES_WITHOUT_RESPONSIVE,
        SHORTLIST_REPORT_FLATTENED_PRINT_STRUCTURE,
        SHORTLIST_REPORT_PRINT_SHEET_RULES,
    ].join('\n');
}
