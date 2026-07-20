import type { ShortlistReportCandidateRow } from '@/modules/jobs/utils/shortlistReport';
import { SHORTLIST_REPORT_PAGE_CONFIG } from '@/modules/jobs/styles/shortlistReportStyles';

/** A4 width when orientation is landscape (297mm). */
export const SHORTLIST_A4_LANDSCAPE_WIDTH_MM = 297;

/** A4 height when orientation is landscape (210mm). */
export const SHORTLIST_A4_LANDSCAPE_HEIGHT_MM = 210;

/**
 * Buffer reserved below the printable page height to absorb cross-browser font
 * metric differences, zoom, and print-scale variance.
 */
export const SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX = 3;

export type ShortlistPrintPageSlice = {
    pageIndex: number;
    totalPages: number;
    candidates: ShortlistReportCandidateRow[];
    showFullHeader: boolean;
    showInsights: boolean;
    /** True when the rendered page exceeds the printable limit (single oversized row). */
    exceedsPrintableHeight?: boolean;
};

export type ShortlistPrintPageMeasureFn = (
    candidates: ShortlistReportCandidateRow[],
    showFullHeader: boolean,
    showInsights: boolean,
) => number;

export function getShortlistPrintableHeightMm(): number {
    const margins = SHORTLIST_REPORT_PAGE_CONFIG.marginMm ?? {};
    const top = margins.top ?? 10;
    const bottom = margins.bottom ?? 22;
    return SHORTLIST_A4_LANDSCAPE_HEIGHT_MM - top - bottom;
}

export function getShortlistPrintContentWidthMm(): number {
    const margins = SHORTLIST_REPORT_PAGE_CONFIG.marginMm ?? {};
    const left = margins.left ?? 12;
    const right = margins.right ?? 12;
    return SHORTLIST_A4_LANDSCAPE_WIDTH_MM - left - right;
}

export function mmToPx(mm: number, parent: ParentNode = document.body): number {
    const probe = document.createElement('div');
    probe.style.height = `${mm}mm`;
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    parent.appendChild(probe);
    const px = probe.getBoundingClientRect().height;
    probe.remove();
    return px;
}

export function getEffectivePrintableHeightPx(
    printableHeightPx: number,
    safetyMarginPx: number = SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
): number {
    return Math.max(0, printableHeightPx - safetyMarginPx);
}

function pageFits(renderedPageHeightPx: number, maxPageHeightPx: number): boolean {
    return renderedPageHeightPx <= maxPageHeightPx;
}

/**
 * Packs candidates onto pages by rendering the full print page for each trial,
 * adding one row at a time, and comparing rendered height to the printable limit.
 * No row counts, header heights, or chrome dimensions are assumed in advance.
 */
export function paginateShortlistByRenderedPageHeight(
    candidates: ShortlistReportCandidateRow[],
    measurePageHeight: ShortlistPrintPageMeasureFn,
    printableHeightPx: number,
    safetyMarginPx: number = SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
): ShortlistPrintPageSlice[] {
    if (candidates.length === 0) {
        return [];
    }

    if (printableHeightPx <= 0) {
        throw new Error('Printable page height must be greater than zero.');
    }

    const maxPageHeightPx = getEffectivePrintableHeightPx(printableHeightPx, safetyMarginPx);
    const pages: ShortlistPrintPageSlice[] = [];
    let candidateIndex = 0;

    while (candidateIndex < candidates.length) {
        const showFullHeader = pages.length === 0;
        const showInsights = pages.length === 0;
        const pageCandidates: ShortlistReportCandidateRow[] = [];

        while (candidateIndex < candidates.length) {
            const nextCandidate = candidates[candidateIndex]!;
            const trialCandidates = [...pageCandidates, nextCandidate];
            const renderedPageHeightPx = measurePageHeight(trialCandidates, showFullHeader, showInsights);

            if (!pageFits(renderedPageHeightPx, maxPageHeightPx) && pageCandidates.length > 0) {
                break;
            }

            pageCandidates.push(nextCandidate);
            candidateIndex += 1;

            if (!pageFits(renderedPageHeightPx, maxPageHeightPx)) {
                break;
            }
        }

        if (pageCandidates.length === 0) {
            throw new Error('Shortlist print pagination stalled: unable to place the next candidate row.');
        }

        const finalPageHeightPx = measurePageHeight(pageCandidates, showFullHeader, showInsights);

        pages.push({
            pageIndex: pages.length,
            totalPages: 0,
            candidates: pageCandidates,
            showFullHeader,
            showInsights,
            exceedsPrintableHeight: !pageFits(finalPageHeightPx, maxPageHeightPx),
        });

        if (pages.length > candidates.length) {
            throw new Error('Shortlist print pagination exceeded candidate count.');
        }
    }

    const totalPages = pages.length;
    return pages.map((page, index) => ({
        ...page,
        pageIndex: index,
        totalPages,
    }));
}
