import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export type CandidateNote = {
    id: number;
    candidate: number;
    note: string;
    created_at: string;
    updated_at: string;
};

type CandidateNotesListPayload =
    | CandidateNote[]
    | { count?: number; results?: CandidateNote[]; next?: string | null; previous?: string | null };

function parseNotesList(data: CandidateNotesListPayload): CandidateNote[] {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object' && Array.isArray(data.results)) return data.results;
    return [];
}

export const candidateNotesService = {
    async listForCandidate(candidateId: number | string, config?: { signal?: AbortSignal }) {
        const response = await apiClient.get(API_ROUTES.notes.list, {
            params: { candidate: candidateId },
            signal: config?.signal,
        });
        return parseNotesList(unwrapApiResponse<CandidateNotesListPayload>(response.data));
    },

    async create(candidateId: number | string, note: string) {
        const response = await apiClient.post(API_ROUTES.notes.list, {
            candidate: candidateId,
            note,
        });
        return unwrapApiResponse<CandidateNote>(response.data);
    },

    async update(noteId: number | string, note: string) {
        const response = await apiClient.patch(API_ROUTES.notes.detail(noteId), { note });
        return unwrapApiResponse<CandidateNote>(response.data);
    },

    async delete(noteId: number | string) {
        await apiClient.delete(API_ROUTES.notes.detail(noteId));
    },
};
