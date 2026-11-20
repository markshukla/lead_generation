import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShortlistReportCandidateSummarySection } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummarySection';
import type { ShortlistReportCandidateRow } from '@/modules/jobs/utils/shortlistReport';

const baseRow: ShortlistReportCandidateRow = {
    id: 1,
    name: 'Asha',
    email: 'asha@example.com',
    status: 'Shortlisted',
    coordinator: 'Unassigned',
    atsScore: '80',
    phone: '—',
    location: 'Pune',
    expectedSalary: null,
    coreSkills: ['React'],
    shortSummary: '',
    currentTitle: 'Engineer',
    currentCompany: '',
    yearsOfExperience: 3,
    notes: ['Called, follow up Monday'],
    screening: {
        round: 'L1',
        totalScore: '4 / 5 (80%)',
        items: [{ question: 'Communication', answer: 'Clear', score: '4 / 5' }],
    },
};

describe('ShortlistReportCandidateSummarySection summary options', () => {
    it('hides notes and screening when no summary option is selected', () => {
        const html = renderToStaticMarkup(<ShortlistReportCandidateSummarySection candidates={[baseRow]} />);
        expect(html).not.toContain('shortlist-report-summary-extra-label');
        expect(html).not.toContain('No notes recorded.');
    });

    it('shows notes and screening when selected', () => {
        const html = renderToStaticMarkup(
            <ShortlistReportCandidateSummarySection candidates={[baseRow]} summaryOptionIds={['notes', 'screening']} />,
        );
        // Each extra is its own highlighted subsection with a light-red label.
        expect(html.match(/shortlist-report-summary-extra-box/g)).toHaveLength(2);
        expect(html).toMatch(/shortlist-report-summary-extra-label">\s*Notes\s*</);
        expect(html).toContain('Called, follow up Monday');
        expect(html).toMatch(/shortlist-report-summary-extra-label">\s*Screening\s*</);
        expect(html).toContain('L1');
        expect(html).toContain('4 / 5 (80%)');
        expect(html).toContain('Communication');
        expect(html).toContain('Clear');
    });

    it('shows empty-state text when a candidate has no notes or screening', () => {
        const html = renderToStaticMarkup(
            <ShortlistReportCandidateSummarySection
                candidates={[{ ...baseRow, notes: [], screening: null }]}
                summaryOptionIds={['notes', 'screening']}
            />,
        );
        expect(html).toContain('No notes recorded.');
        expect(html).toContain('No screening recorded.');
    });
});
