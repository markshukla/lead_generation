'use client';

import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import {
    Banknote,
    Briefcase,
    CalendarDays,
    ChevronDown,
    Filter,
    Search,
    type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AutosuggestFilterInput } from './AutosuggestFilterInput';
import { StatusSearchableFilter } from './StatusSearchableFilter';
import { STATUS_FILTERS } from '@/modules/candidates/constants/candidateStatusFilters';
import { CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION } from '@/modules/candidates/constants/candidateRangeFilterSpecs';
import { RangeFilterPair } from '@/modules/candidates/components/RangeFilterPair';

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

type FacetVariant = 'default' | 'premium';

const INPUT =
    'h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] text-gray-900 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-400';

const PREMIUM_INPUT =
    'h-9 w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50/80 px-3 text-[13px] text-gray-900 placeholder:text-gray-400 transition-shadow focus:border-purple-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-400/30';

function DefaultFacetSection({
    title,
    children,
    defaultOpen = true,
}: {
    title: string;
    children: ReactNode;
    defaultOpen?: boolean;
}) {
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

function PremiumFacetSection({
    title,
    icon: Icon,
    children,
    defaultOpen = false,
}: {
    title: string;
    icon: LucideIcon;
    children: ReactNode;
    defaultOpen?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);

    return (
        <div className="border-b border-gray-100/90 last:border-b-0">
            <button
                type="button"
                onClick={() => setOpen((previous) => !previous)}
                className="flex w-full items-center gap-3 px-1 py-3.5 text-left transition-colors hover:bg-gray-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40 rounded-lg"
                aria-expanded={open}
            >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-700">
                    <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1 text-[13px] font-semibold text-gray-900">{title}</span>
                <ChevronDown
                    className={cn(
                        'h-4 w-4 shrink-0 text-gray-400 transition-transform duration-200',
                        open && 'rotate-180',
                    )}
                />
            </button>
            <div
                className={cn(
                    'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                    open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                )}
            >
                <div className="overflow-hidden">
                    <div className="space-y-4 px-1 pb-4 pt-0.5">{children}</div>
                </div>
            </div>
        </div>
    );
}

function renderRangeSection(
    specs: typeof CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.experience,
    {
        rangeFilters,
        patchRange,
        rangeFilterErrors,
        inputClass,
        isPremium,
    }: {
        rangeFilters: CandidateRangeFilters;
        patchRange: (patch: Partial<CandidateRangeFilters>) => void;
        rangeFilterErrors: Record<string, string | undefined>;
        inputClass: string;
        isPremium: boolean;
    },
) {
    const labelClass = isPremium
        ? 'mb-2 block text-[12px] font-medium text-gray-600'
        : 'mb-1 block text-[11px] font-semibold text-gray-500';
    const numericGapClass = isPremium ? undefined : 'gap-2';

    return specs.map((spec) => (
        <RangeFilterPair
            key={spec.id}
            spec={spec}
            values={rangeFilters}
            onChange={patchRange}
            error={rangeFilterErrors[spec.id]}
            inputClassName={inputClass}
            labelClassName={labelClass}
            inputsContainerClassName={spec.kind === 'numeric' ? numericGapClass : undefined}
            stackDateInputs={isPremium && spec.kind === 'date'}
        />
    ));
}

export function CandidatesFilterFacets({
    textDraft,
    setTextDraft,
    rangeFilters,
    updateRange,
    statusFilter,
    onStatusChange,
    className,
    variant = 'default',
    onRangeChange,
    rangeFilterErrors = {},
}: {
    textDraft: CandidateTextFilters;
    setTextDraft: Dispatch<SetStateAction<CandidateTextFilters>>;
    rangeFilters: CandidateRangeFilters;
    updateRange: (patch: Partial<CandidateRangeFilters>) => void;
    statusFilter: string;
    onStatusChange: (value: string) => void;
    className?: string;
    variant?: FacetVariant;
    /** When set (popover draft mode), range edits update local draft without immediate API apply. */
    onRangeChange?: (patch: Partial<CandidateRangeFilters>) => void;
    rangeFilterErrors?: Record<string, string | undefined>;
}) {
    const isPremium = variant === 'premium';
    const inputClass = isPremium ? PREMIUM_INPUT : INPUT;
    const patchRange = onRangeChange ?? updateRange;

    const rangeSectionProps = {
        rangeFilters,
        patchRange,
        rangeFilterErrors,
        inputClass,
        isPremium,
    };

    const statusSection = isPremium ? (
        <PremiumFacetSection title="Status" icon={Filter} defaultOpen>
            <StatusSearchableFilter value={statusFilter} onChange={onStatusChange} />
        </PremiumFacetSection>
    ) : (
        <DefaultFacetSection title="Status" defaultOpen>
            <div className="relative">
                <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-gray-400" />
                <select
                    className="h-8 w-full cursor-pointer appearance-none rounded-lg border border-gray-200 bg-white pl-8 pr-8 text-[12px] font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-400"
                    value={statusFilter}
                    onChange={(e) => onStatusChange(e.target.value)}
                >
                    {STATUS_FILTERS.map((s) => (
                        <option key={s}>{s}</option>
                    ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            </div>
        </DefaultFacetSection>
    );

    const keywordsSection = isPremium ? (
        <PremiumFacetSection title="Keywords" icon={Search} defaultOpen={false}>
            <AutosuggestFilterInput
                field="full_name"
                label="Full name"
                placeholder="Name contains…"
                value={textDraft.full_name}
                onChange={(v) => setTextDraft((d) => ({ ...d, full_name: v }))}
                inputClassName={inputClass}
            />
            <AutosuggestFilterInput
                field="designation"
                label="Designation / title"
                placeholder="Role or title…"
                value={textDraft.designation}
                onChange={(v) => setTextDraft((d) => ({ ...d, designation: v }))}
                inputClassName={inputClass}
            />
            <AutosuggestFilterInput
                field="skill"
                label="Skill"
                placeholder="Skill contains…"
                value={textDraft.skill}
                onChange={(v) => setTextDraft((d) => ({ ...d, skill: v }))}
                inputClassName={inputClass}
            />
            <AutosuggestFilterInput
                field="notice_period"
                label="Notice period"
                placeholder="Notice…"
                value={textDraft.notice_period}
                onChange={(v) => setTextDraft((d) => ({ ...d, notice_period: v }))}
                inputClassName={inputClass}
            />
        </PremiumFacetSection>
    ) : (
        <DefaultFacetSection title="Keywords" defaultOpen={false}>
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
        </DefaultFacetSection>
    );

    const experienceSection = isPremium ? (
        <PremiumFacetSection title="Experience" icon={Briefcase} defaultOpen={false}>
            {renderRangeSection(CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.experience, rangeSectionProps)}
        </PremiumFacetSection>
    ) : (
        <DefaultFacetSection title="Experience" defaultOpen={false}>
            {renderRangeSection(CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.experience, rangeSectionProps)}
        </DefaultFacetSection>
    );

    const salarySection = isPremium ? (
        <PremiumFacetSection title="Salary" icon={Banknote} defaultOpen={false}>
            {renderRangeSection(CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.salary, rangeSectionProps)}
        </PremiumFacetSection>
    ) : (
        <DefaultFacetSection title="Salary" defaultOpen={false}>
            {renderRangeSection(CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.salary, rangeSectionProps)}
        </DefaultFacetSection>
    );

    const joiningSection = isPremium ? (
        <PremiumFacetSection title="Expected joining" icon={CalendarDays} defaultOpen={false}>
            {renderRangeSection(CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.expected_joining, rangeSectionProps)}
        </PremiumFacetSection>
    ) : (
        <DefaultFacetSection title="Expected joining" defaultOpen={false}>
            {renderRangeSection(CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION.expected_joining, rangeSectionProps)}
        </DefaultFacetSection>
    );

    return (
        <div className={cn('flex flex-col', isPremium && 'px-1', className)}>
            {statusSection}
            {keywordsSection}
            {experienceSection}
            {salarySection}
            {joiningSection}
        </div>
    );
}
