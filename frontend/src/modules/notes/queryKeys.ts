export const notesKeys = {
    all: ['entityNotes'] as const,
    lists: () => [...notesKeys.all, 'list'] as const,
    list: (scope: string, id: number | string) => [...notesKeys.lists(), scope, String(id)] as const,
    bulk: (scope: string, ids: string[]) => [...notesKeys.lists(), 'bulk', scope, ids.join(',')] as const,
};
