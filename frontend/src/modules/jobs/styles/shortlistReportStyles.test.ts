import { describe, expect, it } from 'vitest';
import {
    SHORTLIST_REPORT_PAGE_CONFIG,
    SHORTLIST_REPORT_STYLES,
} from '@/modules/jobs/styles/shortlistReportStyles';
import { composePrintStyles } from '@/shared/print';

describe('shortlist report styles', () => {
    it('uses shared page config and domain-only classes', () => {
        expect(SHORTLIST_REPORT_PAGE_CONFIG).toEqual({
            size: 'A4',
            orientation: 'landscape',
            marginMm: { top: 10, right: 12, bottom: 22, left: 12 },
        });
        expect(SHORTLIST_REPORT_STYLES).toContain('.shortlist-report-sheet');
        expect(SHORTLIST_REPORT_STYLES).toContain('print-color-adjust: exact');
        expect(SHORTLIST_REPORT_STYLES).toContain('.shortlist-report-insights');
        expect(SHORTLIST_REPORT_STYLES).toContain('.shortlist-report-kpi-card--total');
        expect(SHORTLIST_REPORT_STYLES).toContain('.shortlist-report-status-chip-dot');
        expect(SHORTLIST_REPORT_STYLES).toContain('.shortlist-report-print-page');
        expect(SHORTLIST_REPORT_STYLES).not.toContain('padding-bottom: 8mm');
        expect(SHORTLIST_REPORT_STYLES).not.toContain('@page');
    });

    it('composes shared base styles with shortlist domain styles', () => {
        const styles = composePrintStyles(SHORTLIST_REPORT_PAGE_CONFIG, SHORTLIST_REPORT_STYLES);
        expect(styles).toContain('size: A4 landscape');
        expect(styles).toContain('overflow-wrap: anywhere');
        expect(styles).toContain('page-break-inside: avoid');
        expect(styles).toContain('.print-footer-fixed');
        expect(styles).toContain('.shortlist-report-table');
    });
});
