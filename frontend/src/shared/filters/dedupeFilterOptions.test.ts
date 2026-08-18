import { describe, expect, it } from 'vitest';
import { dedupeFilterOptions } from '@/shared/filters/dedupeFilterOptions';

describe('dedupeFilterOptions', () => {
    it('merges case variants into one canonical label', () => {
        const result = dedupeFilterOptions(['bangalore', 'Bangalore', 'BANGALORE']);
        expect(result).toHaveLength(1);
        expect(result[0].toLowerCase()).toBe('bangalore');
    });

    it('merges whitespace variants', () => {
        const result = dedupeFilterOptions(['  Delhi  ', 'Delhi', 'Delhi ']);
        expect(result).toEqual(['Delhi']);
    });

    it('keeps distinct location strings separate', () => {
        const result = dedupeFilterOptions(['Bengaluru', 'Bangalore, India', 'Bangalore']);
        expect(result).toEqual(['Bangalore', 'Bangalore, India', 'Bengaluru']);
    });

    it('picks the most frequent variant as canonical', () => {
        const result = dedupeFilterOptions(['bangalore', 'bangalore', 'Bangalore']);
        expect(result).toEqual(['bangalore']);
    });

    it('returns sorted output', () => {
        const result = dedupeFilterOptions(['Mumbai', 'Delhi', 'Chennai']);
        expect(result).toEqual(['Chennai', 'Delhi', 'Mumbai']);
    });
});
