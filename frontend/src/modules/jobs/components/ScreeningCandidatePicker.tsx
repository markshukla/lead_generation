'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export type ScreeningCandidateOption = {
    id: number;
    name: string;
    email: string | null;
    screened: boolean;
};

type Props = {
    label: string;
    options: ScreeningCandidateOption[];
    selectedId: number | null;
    onChange: (id: number | null) => void;
};

function matches(option: ScreeningCandidateOption, query: string): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return option.name.toLowerCase().includes(q) || (option.email ?? '').toLowerCase().includes(q);
}

/** Search-as-you-type candidate dropdown (ARIA combobox with a listbox popup). */
export function ScreeningCandidatePicker({ label, options, selectedId, onChange }: Props) {
    const inputId = useId();
    const listboxId = useId();
    const wrapperRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);

    const selected = options.find((o) => o.id === selectedId) ?? null;
    const filtered = useMemo(() => options.filter((o) => matches(o, query)), [options, query]);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!wrapperRef.current?.contains(event.target as Node)) {
                setOpen(false);
                setQuery('');
            }
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [open]);

    const openList = () => {
        setOpen(true);
        setActiveIndex(Math.max(0, filtered.findIndex((o) => o.id === selectedId)));
    };

    const choose = (option: ScreeningCandidateOption) => {
        onChange(option.id);
        setOpen(false);
        setQuery('');
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
                openList();
                return;
            }
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + step + filtered.length) % filtered.length));
        } else if (event.key === 'Enter') {
            if (open && filtered[activeIndex]) {
                event.preventDefault();
                choose(filtered[activeIndex]);
            }
        } else if (event.key === 'Escape' && open) {
            setOpen(false);
            setQuery('');
        }
    };

    const activeOption = open ? filtered[activeIndex] : undefined;

    return (
        // While the list is open, Escape closes the list instead of the whole modal.
        <div ref={wrapperRef} className="relative" data-escape-local={open ? 'true' : undefined}>
            <label className="mb-1.5 block text-[11px] font-medium text-gray-600" htmlFor={inputId}>
                {label}
            </label>
            <div className="relative">
                <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                    aria-hidden
                />
                <input
                    ref={inputRef}
                    id={inputId}
                    type="text"
                    role="combobox"
                    aria-expanded={open}
                    aria-controls={listboxId}
                    aria-autocomplete="list"
                    aria-activedescendant={activeOption ? `${listboxId}-${activeOption.id}` : undefined}
                    autoComplete="off"
                    value={open ? query : (selected?.name ?? '')}
                    placeholder={selected && open ? selected.name : 'Search candidate by name or email…'}
                    onFocus={openList}
                    onClick={() => !open && openList()}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setActiveIndex(0);
                        if (!open) setOpen(true);
                    }}
                    onKeyDown={onKeyDown}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-16 text-[13px] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-400/40"
                />
                <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                    {selected ? (
                        <button
                            type="button"
                            onClick={() => {
                                onChange(null);
                                setQuery('');
                                inputRef.current?.focus();
                            }}
                            className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                            aria-label="Clear candidate"
                        >
                            <X className="h-3.5 w-3.5" aria-hidden />
                        </button>
                    ) : null}
                    <ChevronDown className="h-4 w-4 text-gray-400" aria-hidden />
                </div>
            </div>
            {open ? (
                <ul
                    id={listboxId}
                    role="listbox"
                    aria-label={`${label} options`}
                    className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
                >
                    {filtered.length === 0 ? (
                        <li className="px-3 py-2 text-[13px] text-gray-500">
                            {options.length === 0 ? 'No shortlisted candidates yet.' : `No candidates match “${query.trim()}”.`}
                        </li>
                    ) : (
                        filtered.map((option, index) => (
                            <li
                                key={option.id}
                                id={`${listboxId}-${option.id}`}
                                role="option"
                                aria-selected={option.id === selectedId}
                                onPointerDown={(event) => event.preventDefault()}
                                onClick={() => choose(option)}
                                onMouseEnter={() => setActiveIndex(index)}
                                className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-[13px] ${
                                    index === activeIndex ? 'bg-purple-50' : ''
                                } ${option.id === selectedId ? 'font-semibold text-purple-800' : 'text-gray-900'}`}
                            >
                                <span className="min-w-0">
                                    <span className="block truncate">{option.name}</span>
                                    {option.email ? (
                                        <span className="block truncate text-[11px] font-normal text-gray-500">
                                            {option.email}
                                        </span>
                                    ) : null}
                                </span>
                                {option.screened ? null : (
                                    <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-500">
                                        Not screened
                                    </span>
                                )}
                            </li>
                        ))
                    )}
                </ul>
            ) : null}
        </div>
    );
}
