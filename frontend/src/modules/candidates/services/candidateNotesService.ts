import { notesService, type EntityNote } from '@/modules/notes/services/notesService';

export type CandidateNote = EntityNote & {
    candidate: number;
};

export const candidateNotesService = {
    async listForCandidate(candidateId: number | string, config?: { signal?: AbortSignal }) {
        return notesService.list({ candidate: candidateId }, config);
    },

    async create(candidateId: number | string, note: string) {
        return notesService.create({ candidate: candidateId }, note);
    },

    async update(noteId: number | string, note: string) {
        return notesService.update(noteId, note);
    },

    async delete(noteId: number | string) {
        return notesService.delete(noteId);
    },
};
