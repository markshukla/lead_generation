import { describe, expect, it } from 'vitest';
import type { ShortlistReportCandidateRow } from '@/modules/jobs/utils/shortlistReport';
import {
    getEffectivePrintableHeightPx,
    paginateShortlistByRenderedPageHeight,
    SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
} from '@/modules/jobs/utils/shortlistReportPrintLayout';

function makeRows(count: number, nameFactory?: (index: number) => string): ShortlistReportCandidateRow[] {
    return Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        name: nameFactory?.(index) ?? `Candidate ${index + 1}`,
        email: `candidate${index + 1}@example.com`,
        status: 'new',
        coordinator: 'Coordinator',
        atsScore: '80',
        phone: '+1',
        location: 'City',
        expectedSalary: 1000000 + index,
        coreSkills: ['React', 'TypeScript'],
        shortSummary: 'Sample short summary.',
        currentTitle: '',
        currentCompany: '',
        yearsOfExperience: null,
    }));
}

function totalPaginatedRows(pages: ReturnType<typeof paginateShortlistByRenderedPageHeight>): number {
    return pages.reduce((sum, page) => sum + page.candidates.length, 0);
}

function assertEveryPageFitsWithMargin(
    pages: ReturnType<typeof paginateShortlistByRenderedPageHeight>,
    measurePageHeight: (
        candidates: ShortlistReportCandidateRow[],
        showFullHeader: boolean,
        showInsights: boolean,
    ) => number,
    printableHeightPx: number,
    safetyMarginPx: number = SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX,
) {
    const maxPageHeightPx = getEffectivePrintableHeightPx(printableHeightPx, safetyMarginPx);

    for (const page of pages) {
        const renderedPageHeightPx = measurePageHeight(page.candidates, page.showFullHeader, page.showInsights);

        if (page.exceedsPrintableHeight) {
            expect(renderedPageHeightPx).toBeGreaterThan(maxPageHeightPx);
            expect(page.candidates).toHaveLength(1);
            continue;
        }

        expect(renderedPageHeightPx).toBeLessThanOrEqual(maxPageHeightPx);
    }
}

describe('shortlistReportPrintLayout', () => {
    describe('paginateShortlistByRenderedPageHeight', () => {
        const printableHeightPx = 600;
        const safetyMarginPx = SHORTLIST_PRINT_HEIGHT_SAFETY_MARGIN_PX;
        const maxPageHeightPx = getEffectivePrintableHeightPx(printableHeightPx, safetyMarginPx);

        function createFullPageMeasure(options: {
            firstPageChromePx: number;
            continuationChromePx: number;
            footerPx: number;
            rowHeightForCandidate: (candidate: ShortlistReportCandidateRow) => number;
        }) {
            return (
                candidates: ShortlistReportCandidateRow[],
                showFullHeader: boolean,
                showInsights: boolean,
            ) => {
                const chromePx =
                    showFullHeader && showInsights ? options.firstPageChromePx : options.continuationChromePx;
                const rowsPx = candidates.reduce(
                    (sum, candidate) => sum + options.rowHeightForCandidate(candidate),
                    0,
                );
                return chromePx + options.footerPx + rowsPx;
            };
        }

        it('applies the safety margin to the printable height limit', () => {
            expect(maxPageHeightPx).toBe(printableHeightPx - safetyMarginPx);

            const measurePageHeight = createFullPageMeasure({
                firstPageChromePx: 100,
                continuationChromePx: 40,
                footerPx: 20,
                rowHeightForCandidate: () => maxPageHeightPx - 119,
            });

            const pages = paginateShortlistByRenderedPageHeight(
                makeRows(2),
                measurePageHeight,
                printableHeightPx,
                safetyMarginPx,
            );

            expect(pages).toHaveLength(2);
            expect(pages[0]?.candidates).toHaveLength(1);
            expect(pages[1]?.candidates).toHaveLength(1);
        });

        it.each([10, 25, 50, 100, 500, 1000])(
            'paginates %i rows incrementally using only rendered page height',
            (count) => {
                const measurePageHeight = createFullPageMeasure({
                    firstPageChromePx: 220,
                    continuationChromePx: 48,
                    footerPx: 24,
                    rowHeightForCandidate: () => 20,
                });
                const rows = makeRows(count);
                const pages = paginateShortlistByRenderedPageHeight(
                    rows,
                    measurePageHeight,
                    printableHeightPx,
                    safetyMarginPx,
                );

                expect(totalPaginatedRows(pages)).toBe(count);
                assertEveryPageFitsWithMargin(pages, measurePageHeight, printableHeightPx, safetyMarginPx);
            },
        );

        it('moves a tall row to the next page instead of clipping it on a full page', () => {
            const giantRow: ShortlistReportCandidateRow = {
                ...makeRows(1, () => 'Wrapped '.repeat(80))[0]!,
                id: 99,
            };
            const rows = [...makeRows(3), giantRow, ...makeRows(2, (index) => `Tail ${index + 1}`)];

            const measurePageHeight = createFullPageMeasure({
                firstPageChromePx: 100,
                continuationChromePx: 40,
                footerPx: 20,
                rowHeightForCandidate: (candidate) => (candidate.name.startsWith('Wrapped') ? 700 : 30),
            });

            const pages = paginateShortlistByRenderedPageHeight(
                rows,
                measurePageHeight,
                printableHeightPx,
                safetyMarginPx,
            );

            expect(totalPaginatedRows(pages)).toBe(6);

            const giantPage = pages.find((page) => page.candidates.some((row) => row.id === giantRow.id));
            expect(giantPage?.candidates).toHaveLength(1);
            expect(giantPage?.exceedsPrintableHeight).toBe(true);
            assertEveryPageFitsWithMargin(pages, measurePageHeight, printableHeightPx, safetyMarginPx);
        });

        it('does not loop forever when a single row exceeds the printable page height', () => {
            const rows = makeRows(4, (index) => (index === 1 ? 'Overflow '.repeat(120) : `Candidate ${index + 1}`));
            const measurePageHeight = createFullPageMeasure({
                firstPageChromePx: 100,
                continuationChromePx: 40,
                footerPx: 20,
                rowHeightForCandidate: (candidate) => (candidate.name.startsWith('Overflow') ? 900 : 25),
            });

            const pages = paginateShortlistByRenderedPageHeight(
                rows,
                measurePageHeight,
                printableHeightPx,
                safetyMarginPx,
            );

            expect(totalPaginatedRows(pages)).toBe(4);
            expect(pages.some((page) => page.exceedsPrintableHeight)).toBe(true);
            expect(pages.length).toBeLessThanOrEqual(rows.length);
        });

        it('keeps an oversized row alone on its own page', () => {
            const pages = paginateShortlistByRenderedPageHeight(makeRows(1), () => 900, printableHeightPx, safetyMarginPx);
            expect(pages).toHaveLength(1);
            expect(pages[0]?.candidates).toHaveLength(1);
            expect(pages[0]?.exceedsPrintableHeight).toBe(true);
        });

        it('fits fewer rows on page 1 when first-page chrome is taller (e.g. more coordinators)', () => {
            const measureFewCoordinators = createFullPageMeasure({
                firstPageChromePx: 200,
                continuationChromePx: 48,
                footerPx: 24,
                rowHeightForCandidate: () => 20,
            });
            const measureManyCoordinators = createFullPageMeasure({
                firstPageChromePx: 320,
                continuationChromePx: 48,
                footerPx: 24,
                rowHeightForCandidate: () => 20,
            });

            const rows = makeRows(100);
            const fewPages = paginateShortlistByRenderedPageHeight(
                rows,
                measureFewCoordinators,
                printableHeightPx,
                safetyMarginPx,
            );
            const manyPages = paginateShortlistByRenderedPageHeight(
                rows,
                measureManyCoordinators,
                printableHeightPx,
                safetyMarginPx,
            );

            expect(fewPages[0]!.candidates.length).toBeGreaterThan(manyPages[0]!.candidates.length);
        });

        it('accounts for variable row heights such as wrapped names', () => {
            const rows = makeRows(30, (index) =>
                index % 3 === 0 ? `Dr. ${'Very Long Name '.repeat(6)}${index}` : `Candidate ${index + 1}`,
            );
            const measurePageHeight = createFullPageMeasure({
                firstPageChromePx: 220,
                continuationChromePx: 48,
                footerPx: 24,
                rowHeightForCandidate: (candidate) => (candidate.name.length > 40 ? 36 : 18),
            });

            const pages = paginateShortlistByRenderedPageHeight(
                rows,
                measurePageHeight,
                printableHeightPx,
                safetyMarginPx,
            );

            expect(totalPaginatedRows(pages)).toBe(30);
            assertEveryPageFitsWithMargin(pages, measurePageHeight, printableHeightPx, safetyMarginPx);
        });
    });
});
