import { describe, expect, it } from 'vitest';
import { cycleTableSort } from '@/shared/table/TableSortHeader';

describe('cycleTableSort', () => {
    it('cycles inactive → desc → asc → inactive', () => {
        expect(cycleTableSort(null, 'updated_at')).toEqual({ key: 'updated_at', direction: 'desc' });
        expect(cycleTableSort({ key: 'updated_at', direction: 'desc' }, 'updated_at')).toEqual({
            key: 'updated_at',
            direction: 'asc',
        });
        expect(cycleTableSort({ key: 'updated_at', direction: 'asc' }, 'updated_at')).toBeNull();
    });
});
