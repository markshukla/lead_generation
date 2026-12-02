'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { Button } from '@/components/ui/Button';
import { getApiError } from '@/lib/apiUtils';
import { normalizeAutofillArray } from '@/modules/candidates/resume/resumeAutofillUtils';
import type { Candidate } from '@/modules/candidates/services/candidateService';

export type BestMatchCoreSkillsEditorDialogProps = {
    open: boolean;
    candidateName?: string;
    initialSkills?: string[] | null;
    isSaving: boolean;
    onClose: () => void;
    saveSkills: (skills: string[]) => Promise<Candidate>;
};

function skillsListsEqual(a: string[], b: string[]): boolean {
    const left = normalizeAutofillArray(a);
    const right = normalizeAutofillArray(b);
    if (left.length !== right.length) return false;
    return left.every((skill, index) => skill === right[index]);
}

/** Mounted only while open so draft state does not leak across candidates. */
export function BestMatchCoreSkillsEditorDialog({
    open,
    candidateName,
    initialSkills,
    isSaving,
    onClose,
    saveSkills,
}: BestMatchCoreSkillsEditorDialogProps) {
    if (!open) return null;
    return (
        <BestMatchCoreSkillsEditorDialogInner
            candidateName={candidateName}
            initialSkills={initialSkills}
            isSaving={isSaving}
            onClose={onClose}
            saveSkills={saveSkills}
        />
    );
}

type InnerProps = Omit<BestMatchCoreSkillsEditorDialogProps, 'open'>;

function BestMatchCoreSkillsEditorDialogInner({
    candidateName,
    initialSkills,
    isSaving,
    onClose,
    saveSkills,
}: InnerProps) {
    const titleId = useId();
    const inputId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const baseline = useMemo(() => normalizeAutofillArray(initialSkills ?? []), [initialSkills]);
    const [draft, setDraft] = useState<string[]>(() => [...baseline]);
    const [skillInput, setSkillInput] = useState('');
    const [saveError, setSaveError] = useState<string | null>(null);

    useEffect(() => {
        const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || isSaving) return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [isSaving, onClose]);

    const dirty = !skillsListsEqual(draft, baseline);

    const addSkill = useCallback(() => {
        const value = skillInput.trim();
        if (!value) return;
        const lower = value.toLowerCase();
        if (draft.some((skill) => skill.toLowerCase() === lower)) {
            setSkillInput('');
            return;
        }
        setDraft((prev) => [...prev, value]);
        setSkillInput('');
        setSaveError(null);
    }, [draft, skillInput]);

    const removeSkill = useCallback((skill: string) => {
        setDraft((prev) => prev.filter((item) => item !== skill));
        setSaveError(null);
    }, []);

    const handleSave = useCallback(async () => {
        if (isSaving || !dirty) return;
        const normalized = normalizeAutofillArray(draft);
        try {
            await saveSkills(normalized);
            onClose();
        } catch (err) {
            setSaveError(getApiError(err) || 'Failed to save core skills.');
        }
    }, [dirty, draft, isSaving, onClose, saveSkills]);

    const canSave = dirty && !isSaving;

    return (
        <ModalBackdrop
            onClose={() => {
                if (!isSaving) onClose();
            }}
            className="z-[90]"
        >
            <div
                className="flex max-h-[85vh] w-[92vw] max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-4 py-3">
                    <div className="min-w-0">
                        <h2 id={titleId} className="text-sm font-semibold text-gray-900">
                            Core skills
                        </h2>
                        {candidateName ? (
                            <p className="mt-0.5 truncate text-xs text-gray-500">{candidateName}</p>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSaving}
                        className="shrink-0 rounded-lg p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
                        aria-label="Close core skills editor"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="shrink-0 px-4 py-3">
                    <label className="mb-1 block text-xs font-medium text-gray-600" htmlFor={inputId}>
                        Add skill
                    </label>
                    <div className="flex gap-2">
                        <input
                            id={inputId}
                            ref={inputRef}
                            type="text"
                            value={skillInput}
                            onChange={(event) => setSkillInput(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    addSkill();
                                }
                            }}
                            disabled={isSaving}
                            placeholder="e.g. Python (press Enter)"
                            className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 text-[13px] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-400/40 disabled:opacity-60"
                        />
                        <button
                            type="button"
                            onClick={addSkill}
                            disabled={isSaving || !skillInput.trim()}
                            className="shrink-0 rounded-lg bg-purple-600 px-3 py-2 text-sm text-white transition hover:bg-purple-700 disabled:opacity-50"
                        >
                            Add
                        </button>
                    </div>

                    {draft.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-1.5" data-testid="skill-chips">
                            {draft.map((skill) => (
                                <span
                                    key={skill}
                                    className="inline-flex items-center gap-1 rounded-full border border-purple-200 bg-purple-50 px-2.5 py-1 text-xs font-medium text-purple-700"
                                >
                                    {skill}
                                    <button
                                        type="button"
                                        onClick={() => removeSkill(skill)}
                                        disabled={isSaving}
                                        aria-label={`Remove ${skill}`}
                                        className="disabled:opacity-50"
                                    >
                                        <X className="h-3 w-3" aria-hidden />
                                    </button>
                                </span>
                            ))}
                        </div>
                    ) : (
                        <p className="mt-3 text-xs text-gray-400">No core skills yet. Add one above.</p>
                    )}

                    {saveError ? (
                        <p className="mt-2 text-xs text-red-600" role="alert">
                            {saveError}
                        </p>
                    ) : null}
                </div>

                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-100 px-4 py-3">
                    <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSaving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSave()}
                        disabled={!canSave}
                        className="min-w-[88px] gap-1.5"
                    >
                        {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                        {isSaving ? 'Saving…' : 'Save'}
                    </Button>
                </div>
            </div>
        </ModalBackdrop>
    );
}