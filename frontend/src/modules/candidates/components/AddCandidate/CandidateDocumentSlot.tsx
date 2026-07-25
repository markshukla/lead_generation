'use client';

import type { ReactNode } from 'react';
import { Eye, Trash2 } from 'lucide-react';
import {
    ADD_CANDIDATE_DOC_ACTION_PREVIEW,
    ADD_CANDIDATE_DOC_ACTION_REMOVE,
    ADD_CANDIDATE_FILE_INPUT,
    ADD_CANDIDATE_LC,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import { ADD_CANDIDATE_DOC_ACCEPT } from '@/modules/candidates/components/AddCandidate/addCandidateFormConstants';
import { openDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';

export function CandidateDocumentSlot({
    label,
    file,
    onFileChange,
    savedUrl,
    stripSaved,
    onStripSaved,
    error,
    inputKey,
    accept = ADD_CANDIDATE_DOC_ACCEPT,
    onPreview,
}: {
    label: ReactNode;
    file: File | null;
    onFileChange: (f: File | null) => void;
    savedUrl?: string | null;
    stripSaved: boolean;
    onStripSaved: () => void;
    error?: string;
    inputKey: number;
    accept?: string;
    onPreview?: () => void;
}) {
    const hasSavedShowing = Boolean(savedUrl && !stripSaved);
    const canPreview = Boolean(file || hasSavedShowing);
    const displayName = file?.name ?? (hasSavedShowing ? savedUrl?.split('/').pop() || 'Saved file' : null);

    const handlePreview = () => {
        if (onPreview) {
            onPreview();
            return;
        }
        void openDocumentInNewTab({
            file,
            savedHref: savedUrl && !stripSaved ? savedUrl : null,
        });
    };

    const handleRemove = () => {
        if (file) {
            onFileChange(null);
            return;
        }
        if (hasSavedShowing) onStripSaved();
    };

    const showRemove = Boolean(file || hasSavedShowing);

    return (
        <div>
            <label className={`${ADD_CANDIDATE_LC} inline-flex items-center gap-1.5`}>{label}</label>
            <input
                key={inputKey}
                type="file"
                accept={accept}
                onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
                className={ADD_CANDIDATE_FILE_INPUT}
            />
            {displayName ? (
                <p className="mt-1 truncate text-xs text-gray-500" title={displayName}>
                    {displayName}
                </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={handlePreview}
                    disabled={!canPreview}
                    className={ADD_CANDIDATE_DOC_ACTION_PREVIEW}
                >
                    <Eye className="h-3.5 w-3.5" aria-hidden />
                    Preview
                </button>
                {showRemove ? (
                    <button type="button" onClick={handleRemove} className={ADD_CANDIDATE_DOC_ACTION_REMOVE}>
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        Remove
                    </button>
                ) : null}
            </div>
            {stripSaved && savedUrl ? (
                <p className="mt-1.5 text-[11px] text-amber-600">Saved document will be removed when you save.</p>
            ) : null}
            {error ? <p className="mt-0.5 text-xs text-red-500">{error}</p> : null}
        </div>
    );
}
