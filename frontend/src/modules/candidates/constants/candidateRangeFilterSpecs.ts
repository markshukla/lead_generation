import type { CandidateRangeFilters } from '@/modules/candidates/components/CandidatesFilterFacets';

export type CandidateRangeFilterKind = 'numeric' | 'date';

export type CandidateRangeFilterSection = 'experience' | 'salary' | 'expected_joining';

export type CandidateRangeFilterSpec = {
    id: string;
    label: string;
    minKey: keyof CandidateRangeFilters;
    maxKey: keyof CandidateRangeFilters;
    kind: CandidateRangeFilterKind;
    apiMinKey: keyof CandidateRangeFilters;
    apiMaxKey: keyof CandidateRangeFilters;
    chipLabel: string;
    section: CandidateRangeFilterSection;
};

export const CANDIDATE_RANGE_FILTER_SPECS: readonly CandidateRangeFilterSpec[] = [
    {
        id: 'years_exp',
        label: 'Years of experience',
        minKey: 'years_exp_min',
        maxKey: 'years_exp_max',
        kind: 'numeric',
        apiMinKey: 'years_exp_min',
        apiMaxKey: 'years_exp_max',
        chipLabel: 'Experience',
        section: 'experience',
    },
    {
        id: 'current_ctc',
        label: 'Current CTC',
        minKey: 'current_ctc_min',
        maxKey: 'current_ctc_max',
        kind: 'numeric',
        apiMinKey: 'current_ctc_min',
        apiMaxKey: 'current_ctc_max',
        chipLabel: 'Current CTC',
        section: 'salary',
    },
    {
        id: 'expected_ctc',
        label: 'Expected CTC',
        minKey: 'expected_ctc_min',
        maxKey: 'expected_ctc_max',
        kind: 'numeric',
        apiMinKey: 'expected_ctc_min',
        apiMaxKey: 'expected_ctc_max',
        chipLabel: 'Expected CTC',
        section: 'salary',
    },
    {
        id: 'expected_joining',
        label: 'Date range',
        minKey: 'expected_joining_from',
        maxKey: 'expected_joining_to',
        kind: 'date',
        apiMinKey: 'expected_joining_from',
        apiMaxKey: 'expected_joining_to',
        chipLabel: 'Joining',
        section: 'expected_joining',
    },
] as const;

export const CANDIDATE_RANGE_FILTER_SPECS_BY_SECTION: Record<
    CandidateRangeFilterSection,
    readonly CandidateRangeFilterSpec[]
> = {
    experience: CANDIDATE_RANGE_FILTER_SPECS.filter((spec) => spec.section === 'experience'),
    salary: CANDIDATE_RANGE_FILTER_SPECS.filter((spec) => spec.section === 'salary'),
    expected_joining: CANDIDATE_RANGE_FILTER_SPECS.filter((spec) => spec.section === 'expected_joining'),
};
