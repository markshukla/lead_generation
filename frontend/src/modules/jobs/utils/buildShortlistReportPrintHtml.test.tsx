import { describe, expect, it, vi } from 'vitest';
import { buildShortlistReportPrintHtml } from '@/modules/jobs/utils/buildShortlistReportPrintHtml';
import {
    SHORTLIST_REPORT_TITLE,
    type ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';

vi.mock('@/modules/jobs/utils/shortlistReportPrintMeasure', () => ({
    measureShortlistPrintPages: vi.fn(async (model: ShortlistStatusReportModel) => {
        const firstPageSize = 3;
        const continuationPageSize = 5;
        const pages = [];
        let offset = 0;

        while (offset < model.candidates.length) {
            const chunkSize = pages.length === 0 ? firstPageSize : continuationPageSize;
            const candidates = model.candidates.slice(offset, offset + chunkSize);
            pages.push({
                pageIndex: pages.length,
                totalPages: 0,
                candidates,
                showFullHeader: pages.length === 0,
                showInsights: pages.length === 0,
            });
            offset += candidates.length;
        }

        return pages.map((page, index) => ({
            ...page,
            pageIndex: index,
            totalPages: pages.length,
        }));
    }),
}));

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
    kpis: [],
    coordinatorBreakdown: [],
    assignedCoordinators: 0,
    unassignedCoordinators: 0,
    candidates: [],
    showOverflowWarning: false,
    selectionMode: 'all',
    selectedCount: null,
};

describe('buildShortlistReportPrintHtml', () => {
    it('renders explicit print pages with footer page numbers', async () => {
        const rowCount = 8;
        const html = await buildShortlistReportPrintHtml({
            ...baseModel,
            totalCandidates: rowCount,
            candidates: Array.from({ length: rowCount }, (_, index) => ({
                id: index + 1,
                name: `Person ${index + 1}`,
                email: `person${index + 1}@example.com`,
                status: 'new',
                coordinator: 'Coord',
                atsScore: '90',
                phone: '+91',
                location: 'Pune',
                expectedSalary: 1200000,
                coreSkills: ['React', 'TypeScript'],
                shortSummary: 'Notable projects include CRM Platform — Django, PostgreSQL.',
                currentTitle: 'Backend Engineer',
                currentCompany: '',
                yearsOfExperience: 3,
            })),
        });

        expect(html).toContain('shortlist-report-print-page');
        expect(html).toContain('Page 1 of 2');
        expect(html).toContain('Page 2 of 2');
        expect(html).toContain('Job ID: 13');
        expect(html).toContain('Candidate Short Summary');
        expect(html).toContain('Core Skills:');
        expect(html).toContain('Projects:');
        expect(html).toContain('CRM Platform');
        expect(html).toContain('shortlist-report-summary-outline');
        expect(html.match(/shortlist-report-print-page/g)?.length).toBe(3);
    });
});
