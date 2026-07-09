import { describe, expect, it } from 'vitest';
import { buildNotesPreviewMap, latestNotePreview } from '@/modules/notes/utils/notesPreviewUtils';
import type { EntityNote } from '@/modules/notes/services/notesService';

const note = (partial: Partial<EntityNote>): EntityNote => ({
    id: 1,
    user: 1,
    lead: null,
    candidate: null,
    job_description: null,
    note: 'Default',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...partial,
});

describe('notes preview utils', () => {
    it('returns the newest note text', () => {
        const preview = latestNotePreview([
            note({ id: 1, note: 'Older', updated_at: '2026-01-01T00:00:00Z' }),
            note({ id: 2, note: 'Newer', updated_at: '2026-02-01T00:00:00Z' }),
        ]);
        expect(preview).toBe('Newer');
    });

    it('builds a preview map grouped by job id', () => {
        const map = buildNotesPreviewMap(
            [
                note({ id: 1, job_description: 10, note: 'Job 10 note' }),
                note({ id: 2, job_description: 20, note: 'Job 20 note' }),
            ],
            'job_description',
        );
        expect(map.get('10')).toBe('Job 10 note');
        expect(map.get('20')).toBe('Job 20 note');
    });
});
