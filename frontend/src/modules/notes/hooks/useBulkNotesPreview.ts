'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { notesKeys } from '@/modules/notes/queryKeys';
import { notesService } from '@/modules/notes/services/notesService';
import { buildNotesHistoryMap, buildNotesPreviewMap } from '@/modules/notes/utils/notesPreviewUtils';

type BulkScope = 'job_description' | 'candidate';

function stableIdList(ids: Array<number | string>): string[] {
    return [...new Set(ids.map(String))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function useBulkNotesPreview(scope: BulkScope, ids: Array<number | string>) {
    const stableIds = useMemo(() => stableIdList(ids), [ids]);

    const query = useQuery({
        queryKey: notesKeys.bulk(scope, stableIds),
        enabled: stableIds.length > 0,
        queryFn: ({ signal }) => notesService.listBulk(scope, stableIds, { signal }),
        staleTime: 30_000,
    });

    const previewById = useMemo(
        () => buildNotesPreviewMap(query.data ?? [], scope),
        [query.data, scope],
    );

    const notesById = useMemo(
        () => buildNotesHistoryMap(query.data ?? [], scope),
        [query.data, scope],
    );

    return {
        previewById,
        notesById,
        isLoading: query.isLoading,
        isFetching: query.isFetching,
    };
}
