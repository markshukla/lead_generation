'use client';

import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { ChevronDown, Filter } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AutosuggestFilterInput } from './AutosuggestFilterInput';

export const STATUS_FILTERS = [
    'All Status',
    'New',
    'Contacted',
    'Screening',
    'Shortlisted',
    'Interview L1',
    'Interview L2',
    'Offer',
    'Hired',
    'Rejected',
] as const;

export type CandidateTextFilters = {
    search: string;
    full_name: string;
    designation: string;
    skill: string;
    notice_period: string;
};

export type CandidateRangeFilters = {
    years_exp_min: string;
    years_exp_max: string;
    current_ctc_min: string;
    current_ctc_max: string;
    expected_ctc_min: string;
    expected_ctc_max: string;
    expected_joining_from: string;
    expected_joining_to: string;
};

const INPUT =
    'h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] text-gray-900 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-400';

function FacetSection({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
    return (
        <details open={defaultOpen} className="group border-b border-gray-100 last:border-b-0 [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-[12px] font-semibold text-gray-800 select-none">
                {title}
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-3 px-0.5 pb-3">{children}</div>
        </details>
    );
}

export function CandidatesFilterFacets({
    textDraft,
    setTextDraft,
    rangeFilters,
    updateRange,
    statusFilter,
    onStatusChange,
    className,
}: {
    textDraft: CandidateTextFilters;
    setTextDraft: Dispatch<SetStateAction<CandidateTextFilters>>;
    rangeFilters: CandidateRangeFilters;
    updateRange: (patch: Partial<CandidateRangeFilters>) => void;
    statusFilter: string;
    onStatusChange: (value: string) => void;
    className?: string;
}) {
    return (
        <div className={cn('flex flex-col', className)}>
            <FacetSection title="Status" defaultOpen>
                <div className="relative">
                    <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-gray-400" />
                    <select
                        className="h-8 w-full cursor-pointer appearance-none rounded-lg border border-gray-200 bg-white pl-8 pr-8 text-[12px] font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-400"
                        value={statusFilter}
                        onChange={(e) => onStatusChange(e.target.value)}
                    >
                        {STATUS_FILTERS.map((s) => (
                            <option key={s}>
                                {s}
                            </option>
                        ))}
                    </select>
                </div>
            </FacetSection>

            <FacetSection title="Keywords" defaultOpen={false}>
                <AutosuggestFilterInput
                    field="full_name"
                    label="Full name"
                    placeholder="Name contains…"
                    value={textDraft.full_name}
                    onChange={(v) => setTextDraft((d) => ({ ...d, full_name: v }))}
                />
                <AutosuggestFilterInput
                    field="designation"
                    label="Designation / title"
                    placeholder="Role or title…"
                    value={textDraft.designation}
                    onChange={(v) => setTextDraft((d) => ({ ...d, designation: v }))}
                />
                <AutosuggestFilterInput
                    field="skill"
                    label="Skill"
                    placeholder="Skill contains…"
                    value={textDraft.skill}
                    onChange={(v) => setTextDraft((d) => ({ ...d, skill: v }))}
                />
                <AutosuggestFilterInput
                    field="notice_period"
                    label="Notice period"
                    placeholder="Notice…"
                    value={textDraft.notice_period}
                    onChange={(v) => setTextDraft((d) => ({ ...d, notice_period: v }))}
                />
            </FacetSection>

            <FacetSection title="Experience" defaultOpen={false}>
                <div>
                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Years of experience</span>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Min"
                            className={INPUT}
                            value={rangeFilters.years_exp_min}
                            onChange={(e) => updateRange({ years_exp_min: e.target.value })}
                        />
                        <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Max"
                            className={INPUT}
                            value={rangeFilters.years_exp_max}
                            onChange={(e) => updateRange({ years_exp_max: e.target.value })}
                        />
                    </div>
                </div>
            </FacetSection>

            <FacetSection title="Salary" defaultOpen={false}>
                <div>
                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Current CTC</span>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Min"
                            className={INPUT}
                            value={rangeFilters.current_ctc_min}
                            onChange={(e) => updateRange({ current_ctc_min: e.target.value })}
                        />
                        <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Max"
                            className={INPUT}
                            value={rangeFilters.current_ctc_max}
                            onChange={(e) => updateRange({ current_ctc_max: e.target.value })}
                        />
                    </div>
                </div>
                <div>
                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Expected CTC</span>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Min"
                            className={INPUT}
                            value={rangeFilters.expected_ctc_min}
                            onChange={(e) => updateRange({ expected_ctc_min: e.target.value })}
                        />
                        <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Max"
                            className={INPUT}
                            value={rangeFilters.expected_ctc_max}
                            onChange={(e) => updateRange({ expected_ctc_max: e.target.value })}
                        />
                    </div>
                </div>
            </FacetSection>

            <FacetSection title="Expected joining" defaultOpen={false}>
                <div>
                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Date range</span>
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                            type="date"
                            className={INPUT}
                            value={rangeFilters.expected_joining_from}
                            onChange={(e) => updateRange({ expected_joining_from: e.target.value })}
                        />
                        <input
                            type="date"
                            className={INPUT}
                            value={rangeFilters.expected_joining_to}
                            onChange={(e) => updateRange({ expected_joining_to: e.target.value })}
                        />
                    </div>
                </div>
            </FacetSection>
        </div>
    );
}
