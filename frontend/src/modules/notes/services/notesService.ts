import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export type EntityNote = {
    id: number;
    user: number;
    lead: number | null;
    candidate: number | null;
    job_description: number | null;
    note: string;
    created_at: string;
    updated_at: string;
};

type NotesListPayload =
    | EntityNote[]
    | { count?: number; results?: EntityNote[]; next?: string | null; previous?: string | null };

function parseNotesList(data: NotesListPayload): EntityNote[] {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object' && Array.isArray(data.results)) return data.results;
    return [];
}

export type NoteListParams =
    | { candidate: number | string }
    | { lead: number | string }
    | { job_description: number | string };

export type NoteBulkScope = 'candidate' | 'job_description';

function buildListParams(target: NoteListParams): Record<string, string | number> {
    if ('candidate' in target) return { candidate: target.candidate };
    if ('lead' in target) return { lead: target.lead };
    return { job_description: target.job_description };
}

function bulkParamKey(scope: NoteBulkScope): string {
    return scope === 'candidate' ? 'candidate__in' : 'job_description__in';
}

function buildCreatePayload(
    target: NoteListParams,
    note: string,
    pipelineJobId?: number | string,
): Record<string, string | number> {
    const body: Record<string, string | number> = { ...buildListParams(target), note };
    if (pipelineJobId != null && pipelineJobId !== '' && 'candidate' in target) {
        const id = Number(pipelineJobId);
        if (Number.isFinite(id) && id > 0) {
            body.pipeline_job_id = id;
        }
    }
    return body;
}

export const notesService = {
    async list(target: NoteListParams, config?: { signal?: AbortSignal }) {
        const response = await apiClient.get(API_ROUTES.notes.list, {
            params: buildListParams(target),
            signal: config?.signal,
        });
        return parseNotesList(unwrapApiResponse<NotesListPayload>(response.data));
    },

    async listBulk(scope: NoteBulkScope, ids: Array<number | string>, config?: { signal?: AbortSignal }) {
        if (ids.length === 0) return [] as EntityNote[];
        const response = await apiClient.get(API_ROUTES.notes.list, {
            params: { [bulkParamKey(scope)]: ids.map(String).join(',') },
            signal: config?.signal,
        });
        return parseNotesList(unwrapApiResponse<NotesListPayload>(response.data));
    },

    async create(target: NoteListParams, note: string, pipelineJobId?: number | string) {
        const response = await apiClient.post(
            API_ROUTES.notes.list,
            buildCreatePayload(target, note, pipelineJobId),
        );
        return unwrapApiResponse<EntityNote>(response.data);
    },

    async update(noteId: number | string, note: string, pipelineJobId?: number | string) {
        const body: Record<string, string | number> = { note };
        if (pipelineJobId != null && pipelineJobId !== '') {
            const id = Number(pipelineJobId);
            if (Number.isFinite(id) && id > 0) {
                body.pipeline_job_id = id;
            }
        }
        const response = await apiClient.patch(API_ROUTES.notes.detail(noteId), body);
        return unwrapApiResponse<EntityNote>(response.data);
    },

    async delete(noteId: number | string) {
        await apiClient.delete(API_ROUTES.notes.detail(noteId));
    },
};
