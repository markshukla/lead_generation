'use client';

import { useEffect, useRef, useState } from 'react';
import { candidateService } from '@/modules/candidates/services/candidateService';
import { cn } from '@/lib/utils';

export type AutosuggestField = 'full_name' | 'designation' | 'skill' | 'notice_period';

export function AutosuggestFilterInput({
    field,
    label,
    value,
    onChange,
    placeholder,
    className,
    inputClassName,
}: {
    field: AutosuggestField;
    label?: string;
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    className?: string;
    inputClassName?: string;
}) {
    const [open, setOpen] = useState(false);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        const onDoc = (e: MouseEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('click', onDoc);
        return () => document.removeEventListener('click', onDoc);
    }, []);

    useEffect(() => {
        const q = value.trim();
        if (q.length < 2) {
            abortRef.current?.abort();
            abortRef.current = null;
            return;
        }
        abortRef.current?.abort();
        const ac = new AbortController();
        abortRef.current = ac;
        const timer = window.setTimeout(() => {
            setLoading(true);
            void candidateService
                .getCandidateSuggestions(field, q, { signal: ac.signal, limit: 10 })
                .then((list) => {
                    if (!ac.signal.aborted) setSuggestions(list);
                })
                .catch(() => {
                    if (!ac.signal.aborted) setSuggestions([]);
                })
                .finally(() => {
                    if (!ac.signal.aborted) setLoading(false);
                });
        }, 300);
        return () => {
            window.clearTimeout(timer);
            ac.abort();
        };
    }, [field, value]);

    const trimmedQuery = value.trim();
    const visibleSuggestions = trimmedQuery.length < 2 ? [] : suggestions;
    const showLoading = trimmedQuery.length >= 2 && loading;

    return (
        <div ref={wrapRef} className={cn('relative', className)}>
            {label ? <span className="mb-1 block text-[11px] font-semibold text-gray-500">{label}</span> : null}
            <input
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                    setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                placeholder={placeholder}
                autoComplete="off"
                className={cn(
                    'h-8 w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-[12px] text-gray-900 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-400',
                    inputClassName,
                )}
            />
            {open && (showLoading || visibleSuggestions.length > 0) ? (
                <ul className="absolute z-50 mt-1 max-h-44 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 text-[12px] shadow-lg">
                    {showLoading && visibleSuggestions.length === 0 ? (
                        <li className="px-2.5 py-2 text-gray-400">Loading…</li>
                    ) : null}
                    {visibleSuggestions.map((s) => (
                        <li key={`${field}-${s}`}>
                            <button
                                type="button"
                                className="w-full px-2.5 py-1.5 text-left text-gray-800 hover:bg-purple-50"
                                onClick={() => {
                                    onChange(s);
                                    setOpen(false);
                                }}
                            >
                                {s}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}
