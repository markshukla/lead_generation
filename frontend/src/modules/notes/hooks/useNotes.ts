'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getApiError } from '@/lib/apiUtils';
import { notesKeys } from '@/modules/notes/queryKeys';
import { notesService, type EntityNote, type NoteListParams } from '@/modules/notes/services/notesService';

function targetKey(target: NoteListParams | null | undefined): { scope: string; id: string; params: NoteListParams } | null {
    if (!target) return null;
    if ('candidate' in target && target.candidate != null && target.candidate !== '') {
        return { scope: 'candidate', id: String(target.candidate), params: target };
    }
    if ('job_description' in target && target.job_description != null && target.job_description !== '') {
        return { scope: 'job_description', id: String(target.job_description), params: target };
    }
    if ('lead' in target && target.lead != null && target.lead !== '') {
        return { scope: 'lead', id: String(target.lead), params: target };
    }
    return null;
}

export type UseNotesOptions = {
    /** When set, candidate note writes bump that job's activity (shortlist context). */
    pipelineJobId?: number | string;
};

export function useNotes(target: NoteListParams | null | undefined, options?: UseNotesOptions) {
    const queryClient = useQueryClient();
    const resolved = targetKey(target);
    const enabled = Boolean(resolved);

    const listQuery = useQuery({
        queryKey: resolved ? notesKeys.list(resolved.scope, resolved.id) : notesKeys.all,
        enabled,
        queryFn: ({ signal }) => notesService.list(resolved!.params, { signal }),
    });

    const pipelineJobId = options?.pipelineJobId;

    const createMutation = useMutation({
        mutationFn: (note: string) => notesService.create(resolved!.params, note, pipelineJobId),
        onSuccess: (created: EntityNote) => {
            if (!resolved) return;
            queryClient.setQueryData<EntityNote[]>(notesKeys.list(resolved.scope, resolved.id), (prev) => [
                created,
                ...(prev ?? []),
            ]);
        },
        onError: (err) => toast.error(getApiError(err) || 'Failed to create note.'),
    });

    const updateMutation = useMutation({
        mutationFn: ({ noteId, note }: { noteId: number | string; note: string }) =>
            notesService.update(noteId, note, pipelineJobId),
        onSuccess: (updated: EntityNote) => {
            if (!resolved) return;
            queryClient.setQueryData<EntityNote[]>(notesKeys.list(resolved.scope, resolved.id), (prev) =>
                (prev ?? []).map((n) => (n.id === updated.id ? updated : n)),
            );
        },
        onError: (err) => toast.error(getApiError(err) || 'Failed to update note.'),
    });

    const deleteMutation = useMutation({
        mutationFn: (noteId: number | string) => notesService.delete(noteId),
        onSuccess: (_data, noteId) => {
            if (!resolved) return;
            queryClient.setQueryData<EntityNote[]>(notesKeys.list(resolved.scope, resolved.id), (prev) =>
                (prev ?? []).filter((n) => String(n.id) !== String(noteId)),
            );
        },
        onError: (err) => toast.error(getApiError(err) || 'Failed to delete note.'),
    });

    return {
        notes: listQuery.data ?? [],
        isLoading: listQuery.isLoading,
        isFetching: listQuery.isFetching,
        isError: listQuery.isError,
        error: listQuery.error,
        refetch: listQuery.refetch,
        createNote: createMutation.mutateAsync,
        updateNote: updateMutation.mutateAsync,
        deleteNote: deleteMutation.mutateAsync,
        isCreating: createMutation.isPending,
        isUpdating: updateMutation.isPending,
        isDeleting: deleteMutation.isPending,
        isSaving: createMutation.isPending || updateMutation.isPending,
    };
}
