'use client';

import { Filter, RotateCcw, Search, X } from 'lucide-react';
import { CANDIDATE_STATUS_OPTIONS } from '@/modules/candidates/candidateStatus';
import type { BenchPoolFilterChip } from '@/modules/benchpool/hooks/useBenchPoolFilters';
import { ORDERING_OPTIONS, SOURCE_OPTIONS } from '@/modules/benchpool/utils/formatters';
import { cn } from '@/lib/utils';

export function BenchPoolFilters({
    searchDraft,
    onSearchDraftChange,
    onSearchSubmit,
    statusFilter,
    onStatusChange,
    sourceFilter,
    onSourceChange,
    skillFilter,
    onSkillChange,
    ordering,
    onOrderingChange,
    filtersOpen,
    onFiltersOpenChange,
    filterChips,
    activeFilterCount,
    onRemoveChip,
    onClearAll,
    className,
}: {
    searchDraft: string;
    onSearchDraftChange: (value: string) => void;
    onSearchSubmit: () => void;
    statusFilter: string;
    onStatusChange: (value: string) => void;
    sourceFilter: string;
    onSourceChange: (value: string) => void;
    skillFilter: string;
    onSkillChange: (value: string) => void;
    ordering: string;
    onOrderingChange: (value: string) => void;
    filtersOpen: boolean;
    onFiltersOpenChange: (open: boolean) => void;
    filterChips: BenchPoolFilterChip[];
    activeFilterCount: number;
    onRemoveChip: (id: string) => void;
    onClearAll: () => void;
    className?: string;
}) {
    const selectClass =
        'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500';

    return (
        <div className={cn('space-y-3', className)}>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <form
                    className="relative min-w-0 flex-1"
                    onSubmit={(e) => {
                        e.preventDefault();
                        onSearchSubmit();
                    }}
                >
                    <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                        aria-hidden
                    />
                    <input
                        type="search"
                        value={searchDraft}
                        onChange={(e) => onSearchDraftChange(e.target.value)}
                        placeholder="Search candidates…"
                        aria-label="Search candidates"
                        className="h-10 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                </form>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => onFiltersOpenChange(!filtersOpen)}
                        aria-expanded={filtersOpen}
                        aria-controls="benchpool-filter-panel"
                        className={cn(
                            'inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500',
                            filtersOpen
                                ? 'border-purple-200 bg-purple-50 text-purple-700'
                                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50',
                        )}
                    >
                        <Filter className="h-4 w-4" aria-hidden />
                        Filters
                        {activeFilterCount > 0 ? (
                            <span className="rounded-full bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {activeFilterCount}
                            </span>
                        ) : null}
                    </button>
                    <select
                        value={ordering}
                        onChange={(e) => onOrderingChange(e.target.value)}
                        aria-label="Sort candidates"
                        className={selectClass}
                    >
                        {ORDERING_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                                {opt.label}
                            </option>
                        ))}
                    </select>
                    {activeFilterCount > 0 ? (
                        <button
                            type="button"
                            onClick={onClearAll}
                            className="inline-flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-gray-500 transition hover:text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                        >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                            Reset
                        </button>
                    ) : null}
                </div>
            </div>

            {filtersOpen ? (
                <div
                    id="benchpool-filter-panel"
                    className="grid gap-3 rounded-xl border border-gray-100 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
                >
                    <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-gray-600">Status</span>
                        <select
                            value={statusFilter}
                            onChange={(e) => onStatusChange(e.target.value)}
                            className={cn(selectClass, 'w-full')}
                        >
                            <option value="">All statuses</option>
                            {CANDIDATE_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-gray-600">Source</span>
                        <select
                            value={sourceFilter}
                            onChange={(e) => onSourceChange(e.target.value)}
                            className={cn(selectClass, 'w-full')}
                        >
                            <option value="">All sources</option>
                            {SOURCE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-gray-600">Skills</span>
                        <input
                            type="text"
                            value={skillFilter}
                            onChange={(e) => onSkillChange(e.target.value)}
                            placeholder="Filter by skill…"
                            className="h-9 w-full rounded-lg border border-gray-200 px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                    </label>
                    <div className="space-y-2 sm:col-span-2 lg:col-span-4">
                        <p className="text-xs font-semibold text-gray-400">Coming soon</p>
                        <div className="flex flex-wrap gap-2">
                            {['Experience', 'Location', 'Availability', 'Notice Period', 'Resume', 'Recruiter', 'Created Date'].map(
                                (label) => (
                                    <span
                                        key={label}
                                        title="Coming Soon"
                                        className="cursor-not-allowed rounded-full border border-dashed border-gray-200 bg-gray-50 px-3 py-1 text-xs text-gray-400"
                                    >
                                        {label}
                                    </span>
                                ),
                            )}
                        </div>
                    </div>
                </div>
            ) : null}

            {filterChips.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
                    {filterChips.map((chip) => (
                        <button
                            key={chip.id}
                            type="button"
                            onClick={() => onRemoveChip(chip.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2.5 py-1 text-xs font-medium text-purple-700 transition hover:bg-purple-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                        >
                            {chip.label}
                            <X className="h-3 w-3" aria-hidden />
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
