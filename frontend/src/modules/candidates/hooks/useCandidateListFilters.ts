'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
    CandidateRangeFilters,
    CandidateTextFilters,
} from '@/modules/candidates/components/CandidatesFilterFacets';
import type { CandidateListQueryParams } from '@/modules/candidates/services/candidateService';
import {
    buildCandidateApiParams,
    buildCandidateFilterChips,
    EMPTY_CANDIDATE_PANEL_TEXT_FILTERS,
    EMPTY_CANDIDATE_RANGE_FILTERS,
    EMPTY_CANDIDATE_TEXT_FILTERS,
    type CandidateFilterChip,
    type CandidatePanelTextFilters,
} from '@/modules/candidates/utils/candidateListFilters';

type SetPage = (value: number | ((previous: number) => number)) => void;

export function useCandidateListFilters(page: number, setPage: SetPage) {
    const [textDraft, setTextDraft] = useState<CandidateTextFilters>(EMPTY_CANDIDATE_TEXT_FILTERS);
    const [textCommitted, setTextCommitted] = useState<CandidateTextFilters>(EMPTY_CANDIDATE_TEXT_FILTERS);
    const [rangeFilters, setRangeFilters] = useState<CandidateRangeFilters>(EMPTY_CANDIDATE_RANGE_FILTERS);
    const [statusFilter, setStatusFilterState] = useState('All Status');
    const [filtersPanelOpen, setFiltersPanelOpen] = useState(false);

    useEffect(() => {
        const handle = window.setTimeout(() => {
            setTextCommitted((previous) => {
                const same =
                    previous.search === textDraft.search &&
                    previous.full_name === textDraft.full_name &&
                    previous.designation === textDraft.designation &&
                    previous.skill === textDraft.skill &&
                    previous.notice_period === textDraft.notice_period;
                if (!same) setPage(1);
                return same ? previous : textDraft;
            });
        }, 300);
        return () => window.clearTimeout(handle);
    }, [setPage, textDraft]);

    const listParams = useMemo(
        () => buildCandidateApiParams(textCommitted, rangeFilters, statusFilter, page),
        [page, rangeFilters, statusFilter, textCommitted],
    );

    const filterChips = useMemo<CandidateFilterChip[]>(
        () =>
            buildCandidateFilterChips({
                textCommitted,
                rangeFilters,
                statusFilter,
            }),
        [rangeFilters, statusFilter, textCommitted],
    );

    const activeFilterCount = filterChips.length;

    const updateRange = useCallback(
        (patch: Partial<CandidateRangeFilters>) => {
            setRangeFilters((previous) => ({ ...previous, ...patch }));
            setPage(1);
        },
        [setPage],
    );

    const setStatusFilter = useCallback(
        (value: string) => {
            setStatusFilterState(value);
            setPage(1);
        },
        [setPage],
    );

    const removeFilterChip = useCallback(
        (chipId: string) => {
            if (chipId.startsWith('text-')) {
                const key = chipId.replace('text-', '') as keyof CandidateTextFilters;
                setTextDraft((previous) => ({ ...previous, [key]: '' }));
                setTextCommitted((previous) => ({ ...previous, [key]: '' }));
                setPage(1);
                return;
            }
            if (chipId === 'years_exp') {
                setRangeFilters((previous) => ({ ...previous, years_exp_min: '', years_exp_max: '' }));
                setPage(1);
                return;
            }
            if (chipId === 'current_ctc') {
                setRangeFilters((previous) => ({ ...previous, current_ctc_min: '', current_ctc_max: '' }));
                setPage(1);
                return;
            }
            if (chipId === 'expected_ctc') {
                setRangeFilters((previous) => ({ ...previous, expected_ctc_min: '', expected_ctc_max: '' }));
                setPage(1);
                return;
            }
            if (chipId === 'expected_joining') {
                setRangeFilters((previous) => ({
                    ...previous,
                    expected_joining_from: '',
                    expected_joining_to: '',
                }));
                setPage(1);
                return;
            }
            if (chipId === 'status') {
                setStatusFilterState('All Status');
                setPage(1);
            }
        },
        [setPage],
    );

    const clearAllFilters = useCallback(() => {
        setTextDraft(EMPTY_CANDIDATE_TEXT_FILTERS);
        setTextCommitted(EMPTY_CANDIDATE_TEXT_FILTERS);
        setRangeFilters(EMPTY_CANDIDATE_RANGE_FILTERS);
        setStatusFilterState('All Status');
        setPage(1);
    }, [setPage]);

    const resetFilters = useCallback(() => {
        setTextDraft(EMPTY_CANDIDATE_TEXT_FILTERS);
        setTextCommitted(EMPTY_CANDIDATE_TEXT_FILTERS);
        setRangeFilters(EMPTY_CANDIDATE_RANGE_FILTERS);
        setStatusFilterState('All Status');
        setFiltersPanelOpen(false);
    }, []);

    const applyPanelFilters = useCallback(
        (
            panelText: CandidatePanelTextFilters,
            panelRange: CandidateRangeFilters,
            panelStatus: string,
        ) => {
            setTextDraft((previous) => ({ ...previous, ...panelText }));
            setTextCommitted((previous) => ({ ...previous, ...panelText }));
            setRangeFilters(panelRange);
            setStatusFilterState(panelStatus);
            setPage(1);
            setFiltersPanelOpen(false);
        },
        [setPage],
    );

    const snapshotPanelFilters = useCallback(
        () => ({
            panelText: {
                full_name: textDraft.full_name,
                designation: textDraft.designation,
                skill: textDraft.skill,
                notice_period: textDraft.notice_period,
            },
            panelRange: { ...rangeFilters },
            panelStatus: statusFilter,
        }),
        [rangeFilters, statusFilter, textDraft],
    );

    const emptyPanelDraft = useCallback(
        () => ({
            panelText: { ...EMPTY_CANDIDATE_PANEL_TEXT_FILTERS },
            panelRange: { ...EMPTY_CANDIDATE_RANGE_FILTERS },
            panelStatus: 'All Status' as const,
        }),
        [],
    );

    return {
        textDraft,
        setTextDraft,
        textCommitted,
        rangeFilters,
        updateRange,
        statusFilter,
        setStatusFilter,
        filtersPanelOpen,
        setFiltersPanelOpen,
        filterChips,
        activeFilterCount,
        removeFilterChip,
        clearAllFilters,
        resetFilters,
        applyPanelFilters,
        snapshotPanelFilters,
        emptyPanelDraft,
        listParams,
    };
}

export type CandidateListFiltersState = ReturnType<typeof useCandidateListFilters>;

export function withBestMatchJobParams(
    listParams: CandidateListQueryParams,
    jobId: number,
    ordering?: string,
): CandidateListQueryParams {
    return {
        ...listParams,
        best_match_job: jobId,
        ...(ordering ? { ordering } : {}),
    };
}
