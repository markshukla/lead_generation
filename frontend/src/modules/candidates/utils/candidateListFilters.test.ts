import { describe, expect, it } from 'vitest';
import {
    buildCandidateApiParams,
    buildCandidateFilterChips,
    EMPTY_CANDIDATE_RANGE_FILTERS,
    EMPTY_CANDIDATE_TEXT_FILTERS,
    statusFilterToParam,
    statusFiltersToParam,
} from '@/modules/candidates/utils/candidateListFilters';

describe('candidateListFilters', () => {
    it('maps status filter labels to API params', () => {
        expect(statusFilterToParam('All Status')).toBeUndefined();
        expect(statusFilterToParam('Interview L1')).toBe('interview_l1');
    });

    it('maps multi-select status filters to comma-separated API params', () => {
        expect(statusFiltersToParam([])).toBeUndefined();
        expect(statusFiltersToParam(['new'])).toBe('new');
        expect(statusFiltersToParam(['new', 'coding_test'])).toBe('new,coding_test');
    });

    it('builds API params with search and status', () => {
        const params = buildCandidateApiParams(
            { ...EMPTY_CANDIDATE_TEXT_FILTERS, search: 'dhiraj' },
            EMPTY_CANDIDATE_RANGE_FILTERS,
            'New',
            2,
        );
        expect(params).toEqual({
            page: 2,
            search: 'dhiraj',
            status: 'new',
        });
    });

    it('builds filter chips for applied search and status', () => {
        const chips = buildCandidateFilterChips({
            textCommitted: { ...EMPTY_CANDIDATE_TEXT_FILTERS, search: 'sattus' },
            rangeFilters: EMPTY_CANDIDATE_RANGE_FILTERS,
            statusFilter: 'New',
        });
        expect(chips.map((chip) => chip.label)).toEqual(['Search: sattus', 'Status: New']);
    });
});
