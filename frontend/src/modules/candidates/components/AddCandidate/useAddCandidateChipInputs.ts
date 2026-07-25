'use client';

import { useCallback, useState } from 'react';
import {
    isValidEmail,
    validateCandidateFormField,
    type CandidateFormFieldKey,
} from '@/modules/candidates/validation/candidateValidation';
import type { AddCandidateFormFieldUpdater, AddCandidateFormValues } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

type UseAddCandidateChipInputsOptions = {
    form: AddCandidateFormValues;
    setForm: React.Dispatch<React.SetStateAction<AddCandidateFormValues>>;
    setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onFieldEdited?: (key: keyof AddCandidateFormValues) => void;
};

export function useAddCandidateChipInputs({
    form,
    setForm,
    setErrors,
    onFieldEdited,
}: UseAddCandidateChipInputsOptions) {
    const [secondaryEmailInput, setSecondaryEmailInput] = useState('');
    const [skillInput, setSkillInput] = useState('');
    const [tagInput, setTagInput] = useState('');

    const resetChipInputs = useCallback(() => {
        setSecondaryEmailInput('');
        setSkillInput('');
        setTagInput('');
    }, []);

    const upd: AddCandidateFormFieldUpdater = useCallback(
        (key, value) => {
            setForm((prev) => ({ ...prev, [key]: value }));
            setErrors((prev) => ({ ...prev, [key]: '' }));
            onFieldEdited?.(key);
        },
        [onFieldEdited, setErrors, setForm],
    );

    const blurValidate = useCallback(
        (field: CandidateFormFieldKey) => {
            const msg = validateCandidateFormField(field, form, secondaryEmailInput);
            setErrors((prev) => ({ ...prev, [field]: msg ?? '' }));
        },
        [form, secondaryEmailInput, setErrors],
    );

    const addSkill = useCallback(() => {
        const value = skillInput.trim();
        if (value && !form.skills?.includes(value)) {
            upd('skills', [...(form.skills || []), value]);
            setSkillInput('');
        }
    }, [form.skills, skillInput, upd]);

    const addTag = useCallback(() => {
        const value = tagInput.trim();
        if (value && !form.tags?.includes(value)) {
            upd('tags', [...(form.tags || []), value]);
            setTagInput('');
        }
    }, [form.tags, tagInput, upd]);

    const addSecondaryEmail = useCallback(() => {
        const raw = secondaryEmailInput.trim();
        const normalized = raw.toLowerCase();
        if (!raw) return;
        if (!isValidEmail(raw)) {
            setErrors((prev) => ({
                ...prev,
                secondary_email_input: 'Enter a valid email address (e.g. name@example.com).',
            }));
            return;
        }
        setErrors((prev) => ({ ...prev, secondary_email_input: '' }));
        if (form.secondary_emails?.includes(normalized)) {
            setErrors((prev) => ({
                ...prev,
                secondary_email_input: 'This email is already listed.',
            }));
            return;
        }
        if (normalized === form.primary_email?.trim().toLowerCase()) {
            setErrors((prev) => ({
                ...prev,
                secondary_email_input: 'This matches the primary email.',
            }));
            return;
        }
        upd('secondary_emails', [...(form.secondary_emails || []), normalized]);
        setSecondaryEmailInput('');
    }, [form.primary_email, form.secondary_emails, secondaryEmailInput, setErrors, upd]);

    return {
        secondaryEmailInput,
        setSecondaryEmailInput,
        skillInput,
        setSkillInput,
        tagInput,
        setTagInput,
        resetChipInputs,
        upd,
        blurValidate,
        addSkill,
        addTag,
        addSecondaryEmail,
    };
}
