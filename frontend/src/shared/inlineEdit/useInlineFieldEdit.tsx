'use client';

import { useCallback, useState } from 'react';
import { InlineEditControls } from '@/shared/inlineEdit/InlineEditControls';

type EditingCell<TId, TField> = { id: TId; field: TField };

export function useInlineFieldEdit<
    TEntity extends { id?: number | string | null },
    TField extends string,
    TDraft extends Record<string, string>,
    TPayload,
>({
    buildDraft,
    buildPayload,
    onSave,
    onStartEdit,
    getEntityId = (entity) => String(entity.id ?? ''),
    onSaveError,
}: {
    buildDraft: (entity: TEntity) => TDraft;
    buildPayload: (field: TField, draft: TDraft) => TPayload;
    onSave: (id: number | string, payload: TPayload) => Promise<void>;
    onStartEdit?: () => void;
    getEntityId?: (entity: TEntity) => string;
    onSaveError?: (error: unknown) => void;
}) {
    const [inlineEditingCell, setInlineEditingCell] = useState<EditingCell<string, TField> | null>(null);
    const [inlineDraft, setInlineDraft] = useState<TDraft | null>(null);
    const [inlineSavingCellKey, setInlineSavingCellKey] = useState<string | null>(null);

    const cancelEdit = useCallback(() => {
        setInlineEditingCell(null);
        setInlineDraft(null);
    }, []);

    const startEdit = useCallback(
        (entity: TEntity, field: TField) => {
            onStartEdit?.();
            setInlineEditingCell({ id: getEntityId(entity), field });
            setInlineDraft(buildDraft(entity));
        },
        [buildDraft, getEntityId, onStartEdit],
    );

    const updateDraft = useCallback((key: keyof TDraft & string, value: string) => {
        setInlineDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    }, []);

    const saveEdit = useCallback(
        async (entity: TEntity) => {
            if (entity.id == null || !inlineDraft || !inlineEditingCell) return;
            const cellKey = `${getEntityId(entity)}:${inlineEditingCell.field}`;
            setInlineSavingCellKey(cellKey);
            try {
                const payload = buildPayload(inlineEditingCell.field, inlineDraft);
                await onSave(entity.id, payload);
                cancelEdit();
            } catch (err) {
                onSaveError?.(err);
            } finally {
                setInlineSavingCellKey(null);
            }
        },
        [buildPayload, cancelEdit, getEntityId, inlineDraft, inlineEditingCell, onSave, onSaveError],
    );

    const isEditing = useCallback(
        (entity: TEntity, field: TField) =>
            inlineEditingCell?.id === getEntityId(entity) && inlineEditingCell.field === field,
        [getEntityId, inlineEditingCell],
    );

    const isSaving = useCallback(
        (entity: TEntity, field: TField) => inlineSavingCellKey === `${getEntityId(entity)}:${field}`,
        [getEntityId, inlineSavingCellKey],
    );

    const isAnyEditing = inlineEditingCell !== null;

    const handleInlineKeyDown = useCallback(
        async (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, entity: TEntity) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                cancelEdit();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                await saveEdit(entity);
            }
        },
        [cancelEdit, saveEdit],
    );

    const renderControls = useCallback(
        (entity: TEntity, field: TField) => (
            <InlineEditControls
                isSaving={isSaving(entity, field)}
                onSave={(e) => {
                    e.stopPropagation();
                    void saveEdit(entity);
                }}
                onCancel={(e) => {
                    e.stopPropagation();
                    cancelEdit();
                }}
            />
        ),
        [cancelEdit, isSaving, saveEdit],
    );

    return {
        inlineDraft,
        editingCell: inlineEditingCell,
        startEdit,
        cancelEdit,
        updateDraft,
        saveEdit,
        isEditing,
        isSaving,
        isAnyEditing,
        handleInlineKeyDown,
        renderControls,
    };
}
