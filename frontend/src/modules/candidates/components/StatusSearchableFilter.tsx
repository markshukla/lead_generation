'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SELECTABLE_STATUS_FILTERS } from '@/modules/candidates/constants/candidateStatusFilters';

type Props = {
    value: string;
    onChange: (value: string) => void;
    className?: string;
};

export function StatusSearchableFilter({ value, onChange, className }: Props) {
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const filtered = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return SELECTABLE_STATUS_FILTERS;
        return SELECTABLE_STATUS_FILTERS.filter((status) => status.toLowerCase().includes(normalized));
    }, [query]);

    const handleToggle = (status: string) => {
        onChange(value === status ? 'All Status' : status);
    };

    useEffect(() => {
        if (filtered.length === 0) {
            setActiveIndex(0);
            return;
        }
        setActiveIndex((current) => Math.min(current, filtered.length - 1));
    }, [filtered]);

    const focusOption = (index: number) => {
        optionRefs.current[index]?.focus();
    };

    const handleKeyNavigation = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
        if (filtered.length === 0) return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            const nextIndex = Math.min(index + 1, filtered.length - 1);
            setActiveIndex(nextIndex);
            focusOption(nextIndex);
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            const nextIndex = Math.max(index - 1, 0);
            setActiveIndex(nextIndex);
            focusOption(nextIndex);
            return;
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleToggle(filtered[index]);
        }
    };

    return (
        <div className={cn('space-y-3', className)}>
            <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'ArrowDown' && filtered.length > 0) {
                            event.preventDefault();
                            setActiveIndex(0);
                            focusOption(0);
                        }
                    }}
                    placeholder="Search status…"
                    className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50/80 pl-9 pr-3 text-[13px] text-gray-900 placeholder:text-gray-400 transition-shadow focus:border-purple-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-400/30"
                    aria-label="Search status options"
                />
            </div>
            <ul className="max-h-52 space-y-1 overflow-y-auto overscroll-contain pr-0.5" role="listbox" aria-label="Status filters">
                {filtered.length === 0 ? (
                    <li className="px-2 py-3 text-center text-[12px] text-gray-500">No statuses match your search.</li>
                ) : (
                    filtered.map((status, index) => {
                        const selected = value === status;
                        return (
                            <li key={status}>
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected={selected}
                                    ref={(node) => {
                                        optionRefs.current[index] = node;
                                    }}
                                    onClick={() => handleToggle(status)}
                                    onKeyDown={(event) => handleKeyNavigation(event, index)}
                                    className={cn(
                                        'flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] transition-all duration-150',
                                        'hover:bg-purple-50/80 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40',
                                        selected ? 'bg-purple-50 text-purple-900' : 'text-gray-700',
                                        activeIndex === index && 'ring-2 ring-purple-400/20',
                                    )}
                                >
                                    <span
                                        className={cn(
                                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors duration-150',
                                            selected
                                                ? 'border-purple-600 bg-purple-600 text-white'
                                                : 'border-gray-300 bg-white',
                                        )}
                                        aria-hidden
                                    >
                                        {selected ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                                    </span>
                                    <span className="min-w-0 flex-1 font-medium">{status}</span>
                                </button>
                            </li>
                        );
                    })
                )}
            </ul>
        </div>
    );
}
