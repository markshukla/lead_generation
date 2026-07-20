import { CANDIDATE_STATUS_OPTIONS, statusConfigForApiValue } from '@/modules/candidates/candidateStatus';
import type { ColumnFilterOption } from '@/shared/table/types';

/** Pipeline statuses exposed in the Short Listed table column filter. */
const SHORTLIST_STATUS_FILTER_VALUES = [
    'new',
    'coding_test',
    'shortlisted',
    'interview_l1',
    'interview_l2',
    'rejected',
    'offer',
    'hired',
] as const;

const SHORTLIST_STATUS_LABEL_OVERRIDES: Partial<Record<(typeof SHORTLIST_STATUS_FILTER_VALUES)[number], string>> = {
    offer: 'Offered',
    hired: 'Joined',
};

function labelForShortlistStatus(value: (typeof SHORTLIST_STATUS_FILTER_VALUES)[number]): string {
    if (SHORTLIST_STATUS_LABEL_OVERRIDES[value]) {
        return SHORTLIST_STATUS_LABEL_OVERRIDES[value]!;
    }
    return CANDIDATE_STATUS_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

export const SHORTLIST_STATUS_COLUMN_FILTER_OPTIONS: ColumnFilterOption[] = SHORTLIST_STATUS_FILTER_VALUES.map(
    (value) => {
        const config = statusConfigForApiValue(value);
        return {
            value,
            label: labelForShortlistStatus(value),
            dot: config.dot,
            bg: config.bg,
            text: config.text,
        };
    },
);

export function shortlistStatusFilterChipLabel(selectedValues: string[]): string {
    if (selectedValues.length === 0) return '';
    const labels = selectedValues.map((value) => {
        const option = SHORTLIST_STATUS_COLUMN_FILTER_OPTIONS.find((entry) => entry.value === value);
        return option?.label ?? value;
    });
    return labels.join(', ');
}
