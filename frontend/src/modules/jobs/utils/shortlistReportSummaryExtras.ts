import type { EntityNote } from '@/modules/notes/services/notesService';
import { notesService } from '@/modules/notes/services/notesService';
import { fetchSavedJobScreeningRows } from '@/modules/jobs/services/screeningService';
import type { ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';
import type {
    ShortlistReportScreening,
    ShortlistReportSummaryExtras,
} from '@/modules/jobs/utils/shortlistReport';

const NOTES_CHUNK_SIZE = 100;

function noteTime(note: EntityNote): number {
    const time = new Date(note.updated_at || note.created_at).getTime();
    return Number.isFinite(time) ? time : 0;
}

/** Groups candidate notes by candidate id, newest first, dropping blank notes. */
export function groupShortlistReportNotes(notes: EntityNote[]): Map<string, string[]> {
    const grouped = new Map<string, EntityNote[]>();
    for (const note of notes) {
        if (note.candidate == null || !note.note?.trim()) continue;
        const key = String(note.candidate);
        const bucket = grouped.get(key);
        if (bucket) bucket.push(note);
        else grouped.set(key, [note]);
    }
    const result = new Map<string, string[]>();
    for (const [id, bucket] of grouped) {
        result.set(
            id,
            [...bucket].sort((a, b) => noteTime(b) - noteTime(a)).map((note) => note.note.trim()),
        );
    }
    return result;
}

function formatScore(score: number): string {
    return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

/** Converts a saved screening row into report-ready text. Returns null when no questions were saved. */
export function buildShortlistReportScreening(row: ScreeningOverviewRow): ShortlistReportScreening | null {
    const questions = row.questions.filter((q) => q.question?.trim() || q.answer?.trim());
    if (questions.length === 0) return null;

    // Total Score is stored once, as the rating on the first question that has one.
    const rating = row.questions.find((q) => q.rating != null)?.rating ?? null;
    return {
        round: row.interview_detail?.interview_round?.trim() || null,
        totalScore: rating == null ? null : formatScore(rating),
        // Screening questions are free-form question/answer pairs with no per-question score.
        items: questions.map((q) => ({
            question: q.question?.trim() ?? '',
            answer: q.answer?.trim() ?? '',
            score: null,
        })),
    };
}

async function fetchNotesById(candidateIds: number[]): Promise<Map<string, string[]>> {
    const chunks: number[][] = [];
    for (let i = 0; i < candidateIds.length; i += NOTES_CHUNK_SIZE) {
        chunks.push(candidateIds.slice(i, i + NOTES_CHUNK_SIZE));
    }
    const results = await Promise.all(chunks.map((chunk) => notesService.listBulk('candidate', chunk)));
    return groupShortlistReportNotes(results.flat());
}

async function fetchScreeningById(
    jobId: number,
    candidateIds: number[],
): Promise<Map<string, ShortlistReportScreening>> {
    const wanted = new Set(candidateIds);
    const rows = (await fetchSavedJobScreeningRows(jobId)) ?? [];
    const result = new Map<string, ShortlistReportScreening>();
    for (const row of rows) {
        if (!wanted.has(row.candidate_id)) continue;
        const screening = buildShortlistReportScreening(row);
        if (screening) result.set(String(row.candidate_id), screening);
    }
    return result;
}

/**
 * Loads notes and saved screening for the report's candidates.
 * Each source fails independently and is left out, so the report still opens.
 */
export async function fetchShortlistReportSummaryExtras(input: {
    jobId: number | null;
    candidateIds: Array<number | string | undefined>;
}): Promise<ShortlistReportSummaryExtras> {
    const ids = [
        ...new Set(input.candidateIds.map((id) => Number(id)).filter((id) => Number.isFinite(id))),
    ];
    if (ids.length === 0) return {};

    const [notes, screening] = await Promise.allSettled([
        fetchNotesById(ids),
        input.jobId != null ? fetchScreeningById(input.jobId, ids) : Promise.resolve(undefined),
    ]);

    return {
        ...(notes.status === 'fulfilled' ? { notesById: notes.value } : {}),
        ...(screening.status === 'fulfilled' && screening.value ? { screeningById: screening.value } : {}),
    };
}
