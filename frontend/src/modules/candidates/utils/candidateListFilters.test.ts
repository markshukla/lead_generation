import { describe, expect, it } from 'vitest';
import {
    buildCandidateApiParams,
    buildCandidateFilterChips,
    EMPTY_CANDIDATE_RANGE_FILTERS,
    EMPTY_CANDIDATE_TEXT_FILTERS,
    statusFilterToParam,
    statusFiltersToParam,
    validateCandidateRangeFilters,
} from '@/modules/candidates/utils/candidateListFilters';
import { RANGE_DATE_ORDER_ERROR } from '@/shared/validation/rangeFilters';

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

    it('omits invalid expected joining range from API params', () => {
        const range = {
            ...EMPTY_CANDIDATE_RANGE_FILTERS,
            expected_joining_from: '2026-09-01',
            expected_joining_to: '2026-08-01',
        };
        expect(validateCandidateRangeFilters(range).expected_joining).toBe(RANGE_DATE_ORDER_ERROR);

        const params = buildCandidateApiParams(
            EMPTY_CANDIDATE_TEXT_FILTERS,
            range,
            'All Status',
            1,
        );
        expect(params).toEqual({ page: 1 });
    });

    it('includes valid range params from config-driven builder', () => {
        const params = buildCandidateApiParams(
            EMPTY_CANDIDATE_TEXT_FILTERS,
            {
                ...EMPTY_CANDIDATE_RANGE_FILTERS,
                years_exp_min: '2',
                years_exp_max: '6',
            },
            'All Status',
            1,
        );
        expect(params).toEqual({
            page: 1,
            years_exp_min: '2',
            years_exp_max: '6',
        });
    });
});
