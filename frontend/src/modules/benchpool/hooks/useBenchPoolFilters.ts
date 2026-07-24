'use client';

import { useCallback, useMemo, useState } from 'react';
import type { BenchPoolListQueryParams } from '@/modules/benchpool/services/benchpoolService';

export type BenchPoolFilterChip = {
    id: string;
    label: string;
};

const DEFAULT_ORDERING = '-created_at';

export function useBenchPoolFilters(currentPage: number, setCurrentPage: (page: number) => void) {
    const [searchDraft, setSearchDraft] = useState('');
    const [appliedSearch, setAppliedSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [sourceFilter, setSourceFilter] = useState('');
    const [skillFilter, setSkillFilter] = useState('');
    const [ordering, setOrdering] = useState(DEFAULT_ORDERING);
    const [filtersOpen, setFiltersOpen] = useState(false);

    const applySearch = useCallback(() => {
        setAppliedSearch(searchDraft.trim());
        setCurrentPage(1);
    }, [searchDraft, setCurrentPage]);

    const updateStatus = useCallback(
        (value: string) => {
            setStatusFilter(value);
            setCurrentPage(1);
        },
        [setCurrentPage],
    );

    const updateSource = useCallback(
        (value: string) => {
            setSourceFilter(value);
            setCurrentPage(1);
        },
        [setCurrentPage],
    );

    const updateSkill = useCallback(
        (value: string) => {
            setSkillFilter(value);
            setCurrentPage(1);
        },
        [setCurrentPage],
    );

    const updateOrdering = useCallback(
        (value: string) => {
            setOrdering(value || DEFAULT_ORDERING);
            setCurrentPage(1);
        },
        [setCurrentPage],
    );

    const clearAllFilters = useCallback(() => {
        setSearchDraft('');
        setAppliedSearch('');
        setStatusFilter('');
        setSourceFilter('');
        setSkillFilter('');
        setOrdering(DEFAULT_ORDERING);
        setCurrentPage(1);
    }, [setCurrentPage]);

    const filterChips = useMemo((): BenchPoolFilterChip[] => {
        const chips: BenchPoolFilterChip[] = [];
        if (appliedSearch) chips.push({ id: 'search', label: `Search: ${appliedSearch}` });
        if (statusFilter) chips.push({ id: 'status', label: `Status: ${statusFilter}` });
        if (sourceFilter) chips.push({ id: 'source', label: `Source: ${sourceFilter}` });
        if (skillFilter) chips.push({ id: 'skill', label: `Skill: ${skillFilter}` });
        if (ordering !== DEFAULT_ORDERING) chips.push({ id: 'ordering', label: `Sort: ${ordering}` });
        return chips;
    }, [appliedSearch, statusFilter, sourceFilter, skillFilter, ordering]);

    const activeFilterCount = filterChips.length;

    const removeFilterChip = useCallback(
        (chipId: string) => {
            if (chipId === 'search') {
                setSearchDraft('');
                setAppliedSearch('');
            } else if (chipId === 'status') setStatusFilter('');
            else if (chipId === 'source') setSourceFilter('');
            else if (chipId === 'skill') setSkillFilter('');
            else if (chipId === 'ordering') setOrdering(DEFAULT_ORDERING);
            setCurrentPage(1);
        },
        [setCurrentPage],
    );

    const listParams = useMemo((): BenchPoolListQueryParams => {
        const params: BenchPoolListQueryParams = { page: currentPage, ordering };
        if (appliedSearch) params.search = appliedSearch;
        if (statusFilter) params.status = statusFilter;
        if (sourceFilter) params.source = sourceFilter;
        if (skillFilter) params.skill = skillFilter;
        return params;
    }, [appliedSearch, currentPage, ordering, skillFilter, sourceFilter, statusFilter]);

    return {
        searchDraft,
        setSearchDraft,
        appliedSearch,
        applySearch,
        statusFilter,
        setStatusFilter: updateStatus,
        sourceFilter,
        setSourceFilter: updateSource,
        skillFilter,
        setSkillFilter: updateSkill,
        ordering,
        setOrdering: updateOrdering,
        filtersOpen,
        setFiltersOpen,
        filterChips,
        activeFilterCount,
        removeFilterChip,
        clearAllFilters,
        listParams,
    };
}
