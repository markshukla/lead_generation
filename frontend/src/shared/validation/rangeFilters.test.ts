import { describe, expect, it } from 'vitest';
import {
    RANGE_DATE_ORDER_ERROR,
    RANGE_INVALID_NUMBER_ERROR,
    RANGE_NUMERIC_ORDER_ERROR,
    hasInvalidRangeFilters,
    validateRangeFilters,
    validateRangePair,
} from '@/shared/validation/rangeFilters';

const TEST_SPECS = [
    {
        id: 'years_exp',
        minKey: 'years_exp_min',
        maxKey: 'years_exp_max',
        kind: 'numeric' as const,
    },
    {
        id: 'expected_joining',
        minKey: 'expected_joining_from',
        maxKey: 'expected_joining_to',
        kind: 'date' as const,
    },
];

describe('rangeFilters', () => {
    it('accepts valid numeric and date ranges', () => {
        expect(validateRangePair('2', '5', 'numeric')).toBeUndefined();
        expect(validateRangePair('2026-01-01', '2026-06-01', 'date')).toBeUndefined();
    });

    it('rejects numeric ranges where min exceeds max', () => {
        expect(validateRangePair('8', '3', 'numeric')).toBe(RANGE_NUMERIC_ORDER_ERROR);
    });

    it('rejects invalid numeric values when both ends are set', () => {
        expect(validateRangePair('abc', '3', 'numeric')).toBe(RANGE_INVALID_NUMBER_ERROR);
    });

    it('rejects date ranges where start is after end', () => {
        expect(validateRangePair('2026-08-20', '2026-08-01', 'date')).toBe(RANGE_DATE_ORDER_ERROR);
    });

    it('validates all specs via validateRangeFilters', () => {
        const errors = validateRangeFilters(
            {
                years_exp_min: '10',
                years_exp_max: '2',
                expected_joining_from: '2026-09-01',
                expected_joining_to: '2026-08-01',
            },
            TEST_SPECS,
        );
        expect(errors.years_exp).toBe(RANGE_NUMERIC_ORDER_ERROR);
        expect(errors.expected_joining).toBe(RANGE_DATE_ORDER_ERROR);
        expect(hasInvalidRangeFilters(errors)).toBe(true);
    });
});
