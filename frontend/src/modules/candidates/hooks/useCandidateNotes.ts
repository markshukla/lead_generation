'use client';

import { useNotes } from '@/modules/notes/hooks/useNotes';

export function useCandidateNotes(candidateId: number | string | null | undefined) {
    const idKey = candidateId != null && candidateId !== '' ? String(candidateId) : '';
    const enabledTarget = idKey ? { candidate: idKey } : null;
    return useNotes(enabledTarget);
}
