'use client';

import { Check, Loader2, X } from 'lucide-react';

export function InlineEditControls({
    isSaving,
    onSave,
    onCancel,
}: {
    isSaving: boolean;
    onSave: (e: React.MouseEvent) => void;
    onCancel: (e: React.MouseEvent) => void;
}) {
    return (
        <div className="flex shrink-0 items-center gap-1">
            <button
                type="button"
                onClick={onSave}
                disabled={isSaving}
                title="Save"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60"
            >
                {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            </button>
            <button
                type="button"
                onClick={onCancel}
                disabled={isSaving}
                title="Cancel"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60"
            >
                <X className="h-3.5 w-3.5" />
            </button>
        </div>
    );
}
