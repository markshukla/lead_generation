import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    useCandidateListFilters,
    withBestMatchJobParams,
} from '@/modules/candidates/hooks/useCandidateListFilters';
import { RANGE_DATE_ORDER_ERROR } from '@/shared/validation/rangeFilters';

describe('useCandidateListFilters', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('supports candidates-page search, chips, and pagination reset', () => {
        const setPage = vi.fn();
        const { result } = renderHook(() => useCandidateListFilters(3, setPage));

        act(() => {
            result.current.setTextDraft((previous) => ({ ...previous, search: '  Alice  ' }));
        });
        act(() => {
            vi.advanceTimersByTime(300);
        });

        expect(result.current.listParams.search).toBe('Alice');
        expect(result.current.filterChips).toEqual([{ id: 'text-search', label: 'Search: Alice' }]);
        expect(setPage).toHaveBeenCalledWith(1);
    });

    it('supports candidates-page status filters, clear filters, and sorting params', () => {
        const setPage = vi.fn();
        const { result } = renderHook(() => useCandidateListFilters(2, setPage));

        act(() => {
            result.current.setStatusFilter('Shortlisted');
            result.current.updateRange({ years_exp_min: '3', years_exp_max: '6' });
        });

        expect(result.current.activeFilterCount).toBe(2);
        expect(result.current.listParams.status).toBe('shortlisted');

        const sortedParams = withBestMatchJobParams(result.current.listParams, 77, '-updated_at');
        expect(sortedParams).toMatchObject({
            page: 2,
            status: 'shortlisted',
            years_exp_min: '3',
            years_exp_max: '6',
            best_match_job: 77,
            ordering: '-updated_at',
        });

        act(() => {
            result.current.clearAllFilters();
        });

        expect(result.current.activeFilterCount).toBe(0);
        expect(result.current.listParams).toEqual({ page: 2 });
    });

    it('supports short-listed staged apply data and reset-on-reopen behavior', () => {
        const setPage = vi.fn();
        const { result, rerender } = renderHook(({ page }) => useCandidateListFilters(page, setPage), {
            initialProps: { page: 1 },
        });

        act(() => {
            result.current.applyPanelFilters(
                {
                    full_name: 'Alice',
                    designation: '',
                    skill: '',
                    notice_period: '',
                },
                {
                    years_exp_min: '',
                    years_exp_max: '',
                    current_ctc_min: '',
                    current_ctc_max: '',
                    expected_ctc_min: '',
                    expected_ctc_max: '',
                    expected_joining_from: '',
                    expected_joining_to: '',
                },
                'Interview L1',
            );
        });

        expect(result.current.listParams).toMatchObject({
            page: 1,
            full_name: 'Alice',
            status: 'interview_l1',
        });

        rerender({ page: 4 });
        expect(result.current.listParams).toMatchObject({
            page: 4,
            full_name: 'Alice',
            status: 'interview_l1',
        });
        expect(withBestMatchJobParams(result.current.listParams, 55, 'expected_ctc')).toMatchObject({
            page: 4,
            full_name: 'Alice',
            status: 'interview_l1',
            best_match_job: 55,
            ordering: 'expected_ctc',
        });

        act(() => {
            result.current.resetFilters();
        });

        expect(result.current.listParams).toEqual({ page: 4 });
        expect(result.current.snapshotPanelFilters()).toEqual({
            panelText: {
                full_name: '',
                designation: '',
                skill: '',
                notice_period: '',
            },
            panelRange: {
                years_exp_min: '',
                years_exp_max: '',
                current_ctc_min: '',
                current_ctc_max: '',
                expected_ctc_min: '',
                expected_ctc_max: '',
                expected_joining_from: '',
                expected_joining_to: '',
            },
            panelStatus: 'All Status',
        });
    });

    it('derives hasInvalidRangeFilters and omits invalid range from list params', () => {
        const setPage = vi.fn();
        const { result } = renderHook(() => useCandidateListFilters(1, setPage));

        act(() => {
            result.current.updateRange({
                expected_joining_from: '2026-09-01',
                expected_joining_to: '2026-08-01',
            });
        });

        expect(result.current.rangeFilterErrors.expected_joining).toBe(RANGE_DATE_ORDER_ERROR);
        expect(result.current.hasInvalidRangeFilters).toBe(true);
        expect(result.current.listParams).toEqual({ page: 1 });
    });
});
