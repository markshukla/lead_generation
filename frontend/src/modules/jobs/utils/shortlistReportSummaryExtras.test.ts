import { describe, expect, it } from 'vitest';
import type { EntityNote } from '@/modules/notes/services/notesService';
import type { ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';
import {
    buildShortlistReportScreening,
    groupShortlistReportNotes,
} from '@/modules/jobs/utils/shortlistReportSummaryExtras';

function makeNote(overrides: Partial<EntityNote>): EntityNote {
    return {
        id: 1,
        user: 1,
        lead: null,
        candidate: 1,
        job_description: null,
        note: 'note',
        created_at: '2026-11-01T10:00:00Z',
        updated_at: '2026-11-01T10:00:00Z',
        ...overrides,
    };
}

function makeRow(overrides: Partial<ScreeningOverviewRow>): ScreeningOverviewRow {
    return {
        candidate_id: 1,
        candidate_name: 'A',
        candidate_email: null,
        interview_detail: null,
        questions: [],
        ...overrides,
    };
}

describe('groupShortlistReportNotes', () => {
    it('groups notes per candidate, newest first, and drops blank notes', () => {
        const grouped = groupShortlistReportNotes([
            makeNote({ id: 1, candidate: 7, note: 'older', updated_at: '2026-11-01T10:00:00Z' }),
            makeNote({ id: 2, candidate: 7, note: '  newer  ', updated_at: '2026-11-05T10:00:00Z' }),
            makeNote({ id: 3, candidate: 8, note: '   ' }),
            makeNote({ id: 4, candidate: null, note: 'lead note' }),
        ]);

        expect(grouped.get('7')).toEqual(['newer', 'older']);
        expect(grouped.has('8')).toBe(false);
        expect(grouped.size).toBe(1);
    });
});

describe('buildShortlistReportScreening', () => {
    it('returns null when no questions were saved', () => {
        expect(buildShortlistReportScreening(makeRow({ questions: [] }))).toBeNull();
    });

    it('formats round, total score and answers', () => {
        const screening = buildShortlistReportScreening(
            makeRow({
                interview_detail: {
                    id: 3,
                    interview_round: 'L1',
                    interview_status: 'Completed',
                    candidate_answer: [],
                },
                questions: [
                    { id: 1, question: 'Communication', answer: ' Good ', rating: 3.5, remarks: '', stage: '' },
                    { id: 2, question: 'Used Docker?', answer: 'Yes', rating: null, remarks: '', stage: '' },
                    { id: 3, question: '', answer: '', rating: null, remarks: '', stage: '' },
                ],
            }),
        );

        expect(screening).toEqual({
            round: 'L1',
            totalScore: '3.5',
            items: [
                { question: 'Communication', answer: 'Good', score: null },
                { question: 'Used Docker?', answer: 'Yes', score: null },
            ],
        });
    });
});
