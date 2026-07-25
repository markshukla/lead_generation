'use client';

import { X } from 'lucide-react';
import { PHONE_EXAMPLE_PLACEHOLDER } from '@/modules/candidates/validation/candidateValidation';
import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_IC_ERR,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

type IdentitySectionProps = AddCandidateFormSectionBaseProps & {
    secondaryEmailInput: string;
    setSecondaryEmailInput: (value: string) => void;
    onAddSecondaryEmail: () => void;
};

export function IdentitySection({
    form,
    errors,
    onUpdate,
    onBlurValidate,
    secondaryEmailInput,
    setSecondaryEmailInput,
    onAddSecondaryEmail,
}: IdentitySectionProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Identity" />
            <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={ADD_CANDIDATE_LC}>
                            Full Name <span className="text-red-500">*</span>
                        </label>
                        <input
                            type="text"
                            value={form.full_name}
                            onChange={(e) => onUpdate('full_name', e.target.value)}
                            onBlur={() => onBlurValidate('full_name')}
                            placeholder="e.g. Olivia Chen"
                            className={errors.full_name ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.full_name ? <p className="mt-0.5 text-xs text-red-500">{errors.full_name}</p> : null}
                    </div>
                    <div>
                        <label className={ADD_CANDIDATE_LC}>
                            Email Address <span className="text-red-500">*</span>
                        </label>
                        <input
                            type="email"
                            value={form.primary_email}
                            onChange={(e) => onUpdate('primary_email', e.target.value)}
                            onBlur={() => onBlurValidate('primary_email')}
                            placeholder="e.g. olivia@gmail.com"
                            className={errors.primary_email ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.primary_email ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.primary_email}</p>
                        ) : null}
                    </div>
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Phone</label>
                    <input
                        type="tel"
                        value={form.phone || ''}
                        onChange={(e) => onUpdate('phone', e.target.value)}
                        onBlur={() => onBlurValidate('phone')}
                        placeholder={PHONE_EXAMPLE_PLACEHOLDER}
                        className={errors.phone ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.phone ? <p className="mt-0.5 text-xs text-red-500">{errors.phone}</p> : null}
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Secondary Emails</label>
                    <div className="flex gap-2">
                        <input
                            type="email"
                            value={secondaryEmailInput}
                            onChange={(e) => {
                                setSecondaryEmailInput(e.target.value);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    onAddSecondaryEmail();
                                }
                            }}
                            onBlur={() => onBlurValidate('secondary_email_input')}
                            placeholder="e.g. altmail@gmail.com  (press Enter)"
                            className={errors.secondary_email_input ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        <button
                            type="button"
                            onClick={onAddSecondaryEmail}
                            className="shrink-0 rounded-lg bg-gray-600 px-3 py-2 text-sm text-white transition hover:bg-gray-700"
                        >
                            Add
                        </button>
                    </div>
                    {errors.secondary_email_input || errors.secondary_emails ? (
                        <p className="mt-0.5 text-xs text-red-500">
                            {errors.secondary_email_input || errors.secondary_emails}
                        </p>
                    ) : null}
                    {(form.secondary_emails?.length ?? 0) > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {form.secondary_emails!.map((email) => (
                                <span
                                    key={email}
                                    className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700"
                                >
                                    {email}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onUpdate(
                                                'secondary_emails',
                                                form.secondary_emails?.filter((item) => item !== email),
                                            )
                                        }
                                    >
                                        <X className="h-3 w-3" aria-hidden />
                                    </button>
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
