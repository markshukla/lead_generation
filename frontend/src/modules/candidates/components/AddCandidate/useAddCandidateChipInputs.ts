'use client';

import { useCallback, useEffect, useState } from 'react';
import {
    applyLiveEmailFieldErrors,
    normalizePrimaryEmail,
    validateCandidateForm,
    validateCandidateFormField,
    validateLiveEmailFields,
    validateSecondaryEmailCandidate,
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

    useEffect(() => {
        setErrors((prev) =>
            applyLiveEmailFieldErrors(prev, validateLiveEmailFields(form, secondaryEmailInput)),
        );
    }, [form.primary_email, form.secondary_emails, secondaryEmailInput, setErrors]);

    const upd: AddCandidateFormFieldUpdater = useCallback(
        (key, value) => {
            setForm((prev) => ({ ...prev, [key]: value }));
            if (key !== 'primary_email' && key !== 'secondary_emails') {
                setErrors((prev) => ({ ...prev, [key]: '' }));
            }
            onFieldEdited?.(key);
        },
        [onFieldEdited, setErrors, setForm],
    );

    const blurValidate = useCallback(
        (field: CandidateFormFieldKey) => {
            if (field === 'primary_email') {
                const all = validateCandidateForm(form, secondaryEmailInput);
                setErrors((prev) => ({
                    ...prev,
                    primary_email: all.primary_email ?? '',
                    secondary_emails: all.secondary_emails ?? '',
                }));
                return;
            }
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
        if (!raw) return;
        const error = validateSecondaryEmailCandidate(raw, form.primary_email, form.secondary_emails);
        if (error) {
            setErrors((prev) => ({ ...prev, secondary_email_input: error }));
            return;
        }
        const normalized = normalizePrimaryEmail(raw);
        upd('secondary_emails', [...(form.secondary_emails || []), normalized]);
        setSecondaryEmailInput('');
        setErrors((prev) => ({ ...prev, secondary_email_input: '' }));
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
