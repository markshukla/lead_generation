import type { EntityNote } from '@/modules/notes/services/notesService';

export function latestNotePreview(notes: EntityNote[]): string {
    if (notes.length === 0) return '';
    const latest = [...notes].sort((a, b) => {
        const ta = new Date(a.updated_at || a.created_at).getTime();
        const tb = new Date(b.updated_at || b.created_at).getTime();
        return tb - ta;
    })[0];
    return latest?.note?.trim() ?? '';
}

export function buildNotesPreviewMap(
    notes: EntityNote[],
    scope: 'job_description' | 'candidate',
): Map<string, string> {
    const grouped = new Map<string, EntityNote[]>();
    for (const note of notes) {
        const id = note[scope];
        if (id == null) continue;
        const key = String(id);
        const bucket = grouped.get(key);
        if (bucket) bucket.push(note);
        else grouped.set(key, [note]);
    }
    const previews = new Map<string, string>();
    for (const [id, bucket] of grouped) {
        const preview = latestNotePreview(bucket);
        if (preview) previews.set(id, preview);
    }
    return previews;
}

const noteDateFormat = new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
});

export function formatNoteDate(value: string | null | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : noteDateFormat.format(date);
}

export function sortNotesNewestFirst(notes: EntityNote[]): EntityNote[] {
    return [...notes].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
}

/** Every non-blank note per entity id, newest first (for hover history). */
export function buildNotesHistoryMap(
    notes: EntityNote[],
    scope: 'job_description' | 'candidate',
): Map<string, EntityNote[]> {
    const grouped = new Map<string, EntityNote[]>();
    for (const note of notes) {
        const id = note[scope];
        if (id == null || !note.note?.trim()) continue;
        const key = String(id);
        const bucket = grouped.get(key);
        if (bucket) bucket.push(note);
        else grouped.set(key, [note]);
    }
    for (const [key, bucket] of grouped) grouped.set(key, sortNotesNewestFirst(bucket));
    return grouped;
}
