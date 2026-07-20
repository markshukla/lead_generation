import { describe, expect, it } from 'vitest';
import {
    formatReportStatusLabel,
    getStatusChipClassName,
} from '@/modules/jobs/utils/shortlistReportStatus';

describe('shortlistReportStatus', () => {
    it('maps known statuses to chip modifiers', () => {
        expect(getStatusChipClassName('New')).toContain('shortlist-report-status-chip--new');
        expect(getStatusChipClassName('Rejected')).toContain('shortlist-report-status-chip--rejected');
        expect(getStatusChipClassName('coding_test')).toContain('shortlist-report-status-chip--coding');
    });

    it('falls back to default modifier for unknown statuses', () => {
        expect(getStatusChipClassName('Custom Status')).toContain('shortlist-report-status-chip--default');
    });

    it('formats backend enum values into readable labels', () => {
        expect(formatReportStatusLabel('coding_test')).toBe('Coding test');
        expect(formatReportStatusLabel('offer_released')).toBe('Offer Released');
        expect(formatReportStatusLabel('joining')).toBe('Joined');
        expect(formatReportStatusLabel('Interview L1')).toBe('Interview L1');
    });
});
