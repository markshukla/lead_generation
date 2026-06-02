'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getApiError } from '@/lib/apiUtils';
import { candidateNotesKeys } from '@/modules/candidates/queryKeys';
import {
    candidateNotesService,
    type CandidateNote,
} from '@/modules/candidates/services/candidateNotesService';

export function useCandidateNotes(candidateId: number | string | null | undefined) {
    const queryClient = useQueryClient();
    const idKey = candidateId != null && candidateId !== '' ? String(candidateId) : '';
    const enabled = Boolean(idKey);

    const listQuery = useQuery({
        queryKey: candidateNotesKeys.list(idKey),
        enabled,
        queryFn: ({ signal }) => candidateNotesService.listForCandidate(idKey, { signal }),
    });

    const invalidateNotes = async () => {
        await queryClient.invalidateQueries({
            queryKey: candidateNotesKeys.list(idKey),
            refetchType: 'all',
        });
    };

    const createMutation = useMutation({
        mutationFn: (note: string) => candidateNotesService.create(idKey, note),
        onSuccess: (created: CandidateNote) => {
            queryClient.setQueryData<CandidateNote[]>(candidateNotesKeys.list(idKey), (prev) => [
                created,
                ...(prev ?? []),
            ]);
            void invalidateNotes();
        },
        onError: (err) => toast.error(getApiError(err) || 'Failed to create note.'),
    });

    const updateMutation = useMutation({
        mutationFn: ({ noteId, note }: { noteId: number | string; note: string }) =>
            candidateNotesService.update(noteId, note),
        onSuccess: (updated: CandidateNote) => {
            queryClient.setQueryData<CandidateNote[]>(candidateNotesKeys.list(idKey), (prev) =>
                (prev ?? []).map((n) => (n.id === updated.id ? updated : n)),
            );
            void invalidateNotes();
        },
        onError: (err) => toast.error(getApiError(err) || 'Failed to update note.'),
    });

    const deleteMutation = useMutation({
        mutationFn: (noteId: number | string) => candidateNotesService.delete(noteId),
        onSuccess: (_data, noteId) => {
            queryClient.setQueryData<CandidateNote[]>(candidateNotesKeys.list(idKey), (prev) =>
                (prev ?? []).filter((n) => String(n.id) !== String(noteId)),
            );
            void invalidateNotes();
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
