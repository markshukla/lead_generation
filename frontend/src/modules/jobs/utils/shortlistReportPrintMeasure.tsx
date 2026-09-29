import { renderToStaticMarkup } from 'react-dom/server';
import { ShortlistReportPrintPage } from '@/modules/jobs/components/shortlist-report/ShortlistReportPrintPage';
import { buildShortlistReportFlattenedPrintStyles } from '@/modules/jobs/styles/shortlistReportFlattenedPrintStyles';
import {
    getShortlistPrintContentWidthMm,
    getShortlistPrintableHeightMm,
    mmToPx,
    paginateShortlistByRenderedPageHeight,
    SHORTLIST_A4_LANDSCAPE_HEIGHT_MM,
    SHORTLIST_A4_LANDSCAPE_WIDTH_MM,
    SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
    type ShortlistPrintPageSlice,
} from '@/modules/jobs/utils/shortlistReportPrintLayout';
import type {
    ShortlistReportCandidateRow,
    ShortlistReportColumnId,
    ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';

function waitForLayout(): Promise<void> {
    return new Promise((resolve) => {
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => resolve());
        });
    });
}

async function waitForFonts(document: Document): Promise<void> {
    await document.fonts?.ready;
    await waitForLayout();
}

function createMeasureIframe(contentWidthMm: number): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', 'Shortlist report print measure');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = `${SHORTLIST_A4_LANDSCAPE_WIDTH_MM}mm`;
    iframe.style.height = `${SHORTLIST_A4_LANDSCAPE_HEIGHT_MM}mm`;
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    iframe.style.pointerEvents = 'none';

    document.body.appendChild(iframe);

    const doc = iframe.contentDocument;
    if (!doc) {
        iframe.remove();
        throw new Error('Unable to create shortlist print measure iframe.');
    }

    const styles = buildShortlistReportFlattenedPrintStyles();
    doc.open();
    doc.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /><style>${styles}</style></head><body></body></html>`);
    doc.close();

    doc.body.style.width = `${contentWidthMm}mm`;
    doc.body.style.margin = '0';
    doc.body.style.padding = '0';
    doc.body.style.boxSizing = 'border-box';

    return iframe;
}

function measureRenderedPageHeight(doc: Document): number {
    const pageElement = doc.querySelector('.shortlist-report-print-page');
    if (!pageElement) {
        throw new Error('Missing shortlist print page element during measurement.');
    }
    return pageElement.getBoundingClientRect().height;
}

function renderMeasurePageHtml(
    model: ShortlistStatusReportModel,
    candidates: ShortlistReportCandidateRow[],
    showFullHeader: boolean,
    showInsights: boolean,
    visibleColumnIds: ShortlistReportColumnId[],
): string {
    return renderToStaticMarkup(
        <ShortlistReportPrintPage
            model={model}
            visibleColumnIds={visibleColumnIds}
            page={{
                candidates,
                showFullHeader,
                showInsights,
                pageNumber: 1,
                totalPages: 1,
            }}
        />,
    );
}

export function isShortlistPrintLayoutMeasurable(doc: Document = document): boolean {
    const probe = doc.createElement('div');
    probe.style.height = '100px';
    probe.style.width = '100px';
    doc.body.appendChild(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return height > 0;
}

export function isShortlistPrintMeasureSupported(): boolean {
    if (typeof document === 'undefined') {
        return false;
    }
    if (!isShortlistPrintLayoutMeasurable()) {
        return false;
    }
    return mmToPx(getShortlistPrintableHeightMm()) > 0;
}

/**
 * Paginates by mounting each print page in a hidden iframe, adding one candidate
 * row at a time, and comparing the fully rendered page height to the printable
 * area. All chrome (header, KPIs, coordinators, footer) comes from the model.
 */
export async function measureShortlistPrintPages(
    model: ShortlistStatusReportModel,
    visibleColumnIds: ShortlistReportColumnId[],
): Promise<ShortlistPrintPageSlice[]> {
    if (model.candidates.length === 0) {
        return [];
    }

    if (typeof document === 'undefined') {
        throw new Error('Shortlist print pagination requires a browser DOM.');
    }

    const iframe = createMeasureIframe(getShortlistPrintContentWidthMm());
    const doc = iframe.contentDocument!;

    try {
        await waitForFonts(doc);

        const printableHeightPx = mmToPx(getShortlistPrintableHeightMm(), doc.body);
        const measureCache = new Map<string, number>();

        const measurePageHeight = (
            candidates: ShortlistReportCandidateRow[],
            showFullHeader: boolean,
            showInsights: boolean,
        ) => {
            const cacheKey = `${showFullHeader ? '1' : '0'}:${showInsights ? '1' : '0'}:${candidates
                .map((row) => row.id)
                .join(',')}`;

            const cached = measureCache.get(cacheKey);
            if (cached != null) {
                return cached;
            }

            doc.body.innerHTML = renderMeasurePageHtml(model, candidates, showFullHeader, showInsights, visibleColumnIds);
            void doc.body.offsetHeight;
            const height = measureRenderedPageHeight(doc);
            measureCache.set(cacheKey, height);
            return height;
        };

        // Layout read after synchronous HTML injection; fonts were awaited above.
        return paginateShortlistByRenderedPageHeight(
            model.candidates,
            measurePageHeight,
            printableHeightPx,
            SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
        );
    } finally {
        iframe.remove();
    }
}

/** @internal Used by tests to verify each page fits the printable area. */
export async function measureShortlistPrintPageHeights(
    model: ShortlistStatusReportModel,
    visibleColumnIds: ShortlistReportColumnId[],
): Promise<{ pages: ShortlistPrintPageSlice[]; printableHeightPx: number; pageHeightsPx: number[] }> {
    const pages = await measureShortlistPrintPages(model, visibleColumnIds);
    const iframe = createMeasureIframe(getShortlistPrintContentWidthMm());
    const doc = iframe.contentDocument!;

    try {
        await waitForFonts(doc);
        const printableHeightPx = mmToPx(getShortlistPrintableHeightMm(), doc.body);
        const pageHeightsPx = pages.map((page) => {
            doc.body.innerHTML = renderMeasurePageHtml(
                model,
                page.candidates,
                page.showFullHeader,
                page.showInsights,
                visibleColumnIds,
            );
            return measureRenderedPageHeight(doc);
        });

        return { pages, printableHeightPx, pageHeightsPx };
    } finally {
        iframe.remove();
    }
}
