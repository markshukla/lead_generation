import type { CandidateListQueryParams } from '@/modules/candidates/services/candidateService';
import type {
    CandidateRangeFilters,
    CandidateTextFilters,
} from '@/modules/candidates/components/CandidatesFilterFacets';
import { CANDIDATE_RANGE_FILTER_SPECS } from '@/modules/candidates/constants/candidateRangeFilterSpecs';
import {
    hasInvalidRangeFilters,
    isRangeFilterValid,
    validateRangeFilters,
} from '@/shared/validation/rangeFilters';

export const TEXT_CHIP_LABELS: Record<keyof CandidateTextFilters, string> = {
    search: 'Search',
    full_name: 'Name',
    designation: 'Designation',
    skill: 'Skill',
    notice_period: 'Notice',
};

export const EMPTY_CANDIDATE_TEXT_FILTERS: CandidateTextFilters = {
    search: '',
    full_name: '',
    designation: '',
    skill: '',
    notice_period: '',
};

export const EMPTY_CANDIDATE_RANGE_FILTERS: CandidateRangeFilters = {
    years_exp_min: '',
    years_exp_max: '',
    current_ctc_min: '',
    current_ctc_max: '',
    expected_ctc_min: '',
    expected_ctc_max: '',
    expected_joining_from: '',
    expected_joining_to: '',
};

export function formatFilterChipDate(iso: string): string {
    const trimmed = iso.trim().slice(0, 10);
    if (!trimmed) return '';
    const parsed = new Date(`${trimmed}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return trimmed;
    return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function statusFilterToParam(statusFilter: string): string | undefined {
    if (!statusFilter || statusFilter === 'All Status') return undefined;
    return statusFilter.toLowerCase().replace(/\s+/g, '_');
}

export function statusFiltersToParam(statusFilters: string[]): string | undefined {
    const normalized = statusFilters.map((value) => value.trim()).filter(Boolean);
    if (normalized.length === 0) return undefined;
    if (normalized.length === 1) return normalized[0];
    return normalized.join(',');
}

export function buildCandidateApiParams(
    text: CandidateTextFilters,
    range: CandidateRangeFilters,
    statusFilter: string,
    page: number,
): CandidateListQueryParams {
    const params: CandidateListQueryParams = { page };
    const trim = (value: string) => value.trim();
    if (trim(text.search)) params.search = trim(text.search);
    if (trim(text.full_name)) params.full_name = trim(text.full_name);
    if (trim(text.designation)) params.designation = trim(text.designation);
    if (trim(text.skill)) params.skill = trim(text.skill);
    if (trim(text.notice_period)) params.notice_period = trim(text.notice_period);

    for (const spec of CANDIDATE_RANGE_FILTER_SPECS) {
        if (!isRangeFilterValid(range, spec)) continue;
        const minValue = trim(range[spec.minKey]);
        const maxValue = trim(range[spec.maxKey]);
        if (minValue) {
            params[spec.apiMinKey] =
                spec.kind === 'date' ? minValue.slice(0, 10) : minValue;
        }
        if (maxValue) {
            params[spec.apiMaxKey] =
                spec.kind === 'date' ? maxValue.slice(0, 10) : maxValue;
        }
    }
    const status = statusFilterToParam(statusFilter);
    if (status) params.status = status;
    return params;
}

export type CandidateFilterChip = {
    id: string;
    label: string;
};

export type CandidatePanelTextFilters = Pick<
    CandidateTextFilters,
    'full_name' | 'designation' | 'skill' | 'notice_period'
>;

export const EMPTY_CANDIDATE_PANEL_TEXT_FILTERS: CandidatePanelTextFilters = {
    full_name: '',
    designation: '',
    skill: '',
    notice_period: '',
};

export function countPanelFilterSelections(input: {
    panelText: CandidatePanelTextFilters;
    rangeFilters: CandidateRangeFilters;
    statusFilter: string;
}): number {
    return buildCandidateFilterChips({
        textCommitted: { ...EMPTY_CANDIDATE_TEXT_FILTERS, ...input.panelText },
        rangeFilters: input.rangeFilters,
        statusFilter: input.statusFilter,
    }).length;
}

export function buildCandidateFilterChips(input: {
    textCommitted: CandidateTextFilters;
    rangeFilters: CandidateRangeFilters;
    statusFilter: string;
}): CandidateFilterChip[] {
    const chips: CandidateFilterChip[] = [];
    const trim = (value: string) => value.trim();

    (Object.keys(TEXT_CHIP_LABELS) as (keyof CandidateTextFilters)[]).forEach((key) => {
        const value = trim(input.textCommitted[key]);
        if (!value) return;
        const short = value.length > 40 ? `${value.slice(0, 40)}…` : value;
        chips.push({
            id: `text-${String(key)}`,
            label: `${TEXT_CHIP_LABELS[key]}: ${short}`,
        });
    });

    for (const spec of CANDIDATE_RANGE_FILTER_SPECS) {
        const minValue = trim(input.rangeFilters[spec.minKey]);
        const maxValue = trim(input.rangeFilters[spec.maxKey]);
        if (!minValue && !maxValue) continue;

        if (spec.kind === 'date') {
            chips.push({
                id: spec.id,
                label: `${spec.chipLabel}: ${minValue ? formatFilterChipDate(minValue) : '…'} – ${maxValue ? formatFilterChipDate(maxValue) : '…'}`,
            });
            continue;
        }

        chips.push({
            id: spec.id,
            label: `${spec.chipLabel}: ${minValue || '…'}–${maxValue || '…'}`,
        });
    }
    if (input.statusFilter && input.statusFilter !== 'All Status') {
        chips.push({
            id: 'status',
            label: `Status: ${input.statusFilter}`,
        });
    }

    return chips;
}

export function validateCandidateRangeFilters(
    rangeFilters: CandidateRangeFilters,
): Record<string, string | undefined> {
    return validateRangeFilters(rangeFilters, CANDIDATE_RANGE_FILTER_SPECS);
}

export function candidateRangeFiltersAreInvalid(rangeFilters: CandidateRangeFilters): boolean {
    return hasInvalidRangeFilters(validateCandidateRangeFilters(rangeFilters));
}
