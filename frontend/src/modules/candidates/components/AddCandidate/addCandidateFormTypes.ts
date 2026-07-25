import type { ReactNode } from 'react';
import type { CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import type { CandidateFormFieldKey } from '@/modules/candidates/validation/candidateValidation';

export type AddCandidateFormValues = CreateCandidatePayload;

export type AddCandidateFormFieldUpdater = <K extends keyof AddCandidateFormValues>(
    key: K,
    value: AddCandidateFormValues[K],
) => void;

export type AddCandidateFormSectionBaseProps = {
    form: AddCandidateFormValues;
    errors: Record<string, string>;
    onUpdate: AddCandidateFormFieldUpdater;
    onBlurValidate: (field: CandidateFormFieldKey) => void;
};

export type AddCandidateFormBannerSlot = ReactNode;
