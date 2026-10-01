import { describe, expect, it } from 'vitest';
import {
    SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    SHORTLIST_REPORT_TITLE,
    type ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';
import {
    isShortlistPrintMeasureSupported,
    measureShortlistPrintPageHeights,
    measureShortlistPrintPages,
} from '@/modules/jobs/utils/shortlistReportPrintMeasure';

const baseModel: ShortlistStatusReportModel = {
    reportTitle: SHORTLIST_REPORT_TITLE,
    companyName: 'Acme',
    jobTitle: 'Engineer',
    jobOwnerLabel: 'Owner',
    jobOwnerEmail: 'owner@example.com',
    jobId: 13,
    generatedAt: '2026-07-20T00:00:00.000Z',
    generatedAtLabel: '20/07/2026, 11:09',
    scopeLabel: 'All shortlisted candidates',
    totalCandidates: 0,
    statusSummary: [],
    kpis: [
        { key: 'new', label: 'New', count: 10 },
        { key: 'contacted', label: 'Contacted', count: 5 },
        { key: 'screening', label: 'Screening', count: 3 },
    ],
    coordinatorBreakdown: [
        { label: 'Coord A', count: 10 },
        { label: 'Coord B', count: 8 },
    ],
    assignedCoordinators: 2,
    unassignedCoordinators: 0,
    candidates: [],
    showOverflowWarning: false,
    selectionMode: 'all',
    selectedCount: null,
};

function makeCandidates(count: number, nameFactory?: (index: number) => string) {
    return Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        name: nameFactory?.(index) ?? `Candidate ${index + 1}`,
        email: `candidate${index + 1}@example.com`,
        status: index % 2 === 0 ? 'new' : 'contacted',
        coordinator: index % 3 === 0 ? 'Coordinator With A Long Display Name' : 'Coord',
        atsScore: `${80 + (index % 20)}`,
        phone: `+91 98765${String(index).padStart(5, '0')}`,
        location: index % 4 === 0 ? 'Bengaluru, Karnataka, India' : 'Pune',
        expectedSalary: 1200000 + index,
        coreSkills: index % 2 === 0 ? ['React', 'TypeScript', 'Node.js'] : ['Python', 'Django'],
        shortSummary: 'Experienced engineer with full-stack skills.',
        currentTitle: '',
        currentCompany: '',
        yearsOfExperience: null,
    }));
}

function assertPaginationIntegrity(
    pages: Awaited<ReturnType<typeof measureShortlistPrintPages>>,
    expectedCount: number,
) {
    const paginatedCount = pages.reduce((sum, page) => sum + page.candidates.length, 0);
    const paginatedIds = pages.flatMap((page) => page.candidates.map((row) => row.id));
    const uniqueIds = new Set(paginatedIds);

    expect(paginatedCount).toBe(expectedCount);
    expect(uniqueIds.size).toBe(expectedCount);
    expect(pages[0]?.showFullHeader).toBe(true);
    expect(pages[0]?.showInsights).toBe(true);
    expect(pages.every((page) => page.totalPages === pages.length)).toBe(true);
    expect(pages.every((page) => page.candidates.length > 0)).toBe(true);

    if (pages.length > 1) {
        expect(pages[1]?.showFullHeader).toBe(false);
        expect(pages[1]?.showInsights).toBe(false);
    }
}

const measureSupported = isShortlistPrintMeasureSupported();

describe.skipIf(!measureSupported)('measureShortlistPrintPages', () => {
    it.each([10, 25, 50, 100, 500, 1000])(
        'paginates %i rows without loss',
        async (count) => {
            const pages = await measureShortlistPrintPages({
                ...baseModel,
                totalCandidates: count,
                candidates: makeCandidates(count),
            }, SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS);

            assertPaginationIntegrity(pages, count);
        },
        30_000,
    );

    it('fits every page within the printable height', async () => {
        const { pages, printableHeightPx, pageHeightsPx } = await measureShortlistPrintPageHeights({
            ...baseModel,
            totalCandidates: 25,
            candidates: makeCandidates(25),
        }, SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS);

        expect(pages.length).toBeGreaterThan(1);
        for (const pageHeightPx of pageHeightsPx) {
            expect(pageHeightPx).toBeLessThanOrEqual(printableHeightPx + 0.5);
        }
    });

    it('handles long wrapped candidate names', async () => {
        const count = 25;
        const { pages, printableHeightPx, pageHeightsPx } = await measureShortlistPrintPageHeights({
            ...baseModel,
            totalCandidates: count,
            candidates: makeCandidates(count, (index) =>
                index % 2 === 0
                    ? `Dr. ${'Very Long Candidate Name '.repeat(4)}${index}`
                    : `Candidate ${index + 1}`,
            ),
        }, SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS);

        assertPaginationIntegrity(pages, count);
        for (const pageHeightPx of pageHeightsPx) {
            expect(pageHeightPx).toBeLessThanOrEqual(printableHeightPx + 0.5);
        }
    });

    it('uses continuation pages with table headers only after page 1', async () => {
        const pages = await measureShortlistPrintPages({
            ...baseModel,
            totalCandidates: 50,
            candidates: makeCandidates(50),
        }, SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS);

        expect(pages.length).toBeGreaterThan(1);
        expect(pages.slice(1).every((page) => !page.showFullHeader && !page.showInsights)).toBe(true);
    });
});
