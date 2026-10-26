'use client';

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { InstantHoverTooltip } from '@/components/ui/InstantHoverTooltip';
import { cn } from '@/lib/utils';

export type TableSortState = { key: string; direction: 'asc' | 'desc' } | null;

type TableSortHeaderProps = {
    label: string;
    sortKey: string;
    sort: TableSortState;
    onSort: (key: string) => void;
    align?: 'left' | 'right' | 'center';
    /** When true, first click sorts A→Z (asc) instead of high→low (desc). */
    alphabetical?: boolean;
};

export function TableSortHeader({
    label,
    sortKey,
    sort,
    onSort,
    align = 'left',
    alphabetical = false,
}: TableSortHeaderProps) {
    const active = sort?.key === sortKey;
    const direction = active ? sort.direction : null;
    const SortIcon = direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown;
    const tooltip = !active
        ? alphabetical
            ? `Sort ${label}: A to Z`
            : `Sort ${label}: high to low`
        : alphabetical
          ? direction === 'asc'
              ? 'Sorted A to Z - click for Z to A'
              : 'Sorted Z to A - click for A to Z'
          : direction === 'desc'
            ? 'Sorted high to low - click for low to high'
            : 'Sorted low to high - click to clear sort';

    return (
        <InstantHoverTooltip content={tooltip}>
            <button
                type="button"
                onClick={() => onSort(sortKey)}
                className={cn(
                    'group inline-flex w-full min-w-0 flex-col gap-0.5 leading-none hover:text-blue-900',
                    align === 'right' && 'items-end text-right',
                    align === 'center' && 'items-center text-center',
                    align === 'left' && 'items-start text-left',
                    active && 'text-blue-900',
                )}
                aria-label={`Sort by ${label}${active ? `, ${direction === 'asc' ? 'ascending' : 'descending'}` : ''}`}
            >
                <span className="block w-full min-w-0 truncate">{label}</span>
                <span
                    className={cn(
                        'inline-flex items-center gap-0.5 rounded px-1 py-px normal-case',
                        direction === 'asc' && 'bg-emerald-50 text-emerald-700',
                        direction === 'desc' && 'bg-rose-50 text-rose-700',
                        !direction && 'text-blue-500 group-hover:text-blue-700',
                    )}
                >
                    <SortIcon className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" aria-hidden />
                    {direction ? (
                        <span className="text-[9px] font-bold uppercase tracking-wide">
                            {direction === 'asc' ? 'Asc' : 'Desc'}
                        </span>
                    ) : null}
                </span>
            </button>
        </InstantHoverTooltip>
    );
}

/** Cycle: inactive → desc → asc → inactive (matches short list modal). */
export function cycleTableSort(prev: TableSortState, key: string, alphabetical = false): TableSortState {
    if (alphabetical) {
        if (!prev || prev.key !== key) return { key, direction: 'asc' };
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
    }
    if (!prev || prev.key !== key) return { key, direction: 'desc' };
    if (prev.direction === 'desc') return { key, direction: 'asc' };
    return null;
}
