export const RANGE_DATE_ORDER_ERROR = 'End date must be on or after start date.';
export const RANGE_NUMERIC_ORDER_ERROR = 'Max must be greater than or equal to min.';
export const RANGE_INVALID_NUMBER_ERROR = 'Enter a valid number.';

export type RangeFilterKind = 'numeric' | 'date';

export type RangeFilterSpec = {
    id: string;
    minKey: string;
    maxKey: string;
    kind: RangeFilterKind;
};

function normalizeIsoDate(value: string): string | null {
    const iso = value.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    return iso;
}

export function validateRangePair(
    min: string,
    max: string,
    kind: RangeFilterKind,
): string | undefined {
    const minTrim = min.trim();
    const maxTrim = max.trim();

    if (!minTrim || !maxTrim) return undefined;

    if (kind === 'date') {
        const minIso = normalizeIsoDate(minTrim);
        const maxIso = normalizeIsoDate(maxTrim);
        if (!minIso || !maxIso) return undefined;
        if (minIso > maxIso) return RANGE_DATE_ORDER_ERROR;
        return undefined;
    }

    const minNum = Number(minTrim);
    const maxNum = Number(maxTrim);
    if (Number.isNaN(minNum) || Number.isNaN(maxNum)) return RANGE_INVALID_NUMBER_ERROR;
    if (minNum > maxNum) return RANGE_NUMERIC_ORDER_ERROR;
    return undefined;
}

export function validateRangeFilters<T extends Record<string, string>>(
    values: T,
    specs: readonly RangeFilterSpec[],
): Record<string, string | undefined> {
    const errors: Record<string, string | undefined> = {};
    for (const spec of specs) {
        errors[spec.id] = validateRangePair(
            values[spec.minKey] ?? '',
            values[spec.maxKey] ?? '',
            spec.kind,
        );
    }
    return errors;
}

export function hasInvalidRangeFilters(errors: Record<string, string | undefined>): boolean {
    return Object.values(errors).some(Boolean);
}

export function isRangeFilterValid<T extends Record<string, string>>(
    values: T,
    spec: RangeFilterSpec,
): boolean {
    return !validateRangePair(values[spec.minKey] ?? '', values[spec.maxKey] ?? '', spec.kind);
}
