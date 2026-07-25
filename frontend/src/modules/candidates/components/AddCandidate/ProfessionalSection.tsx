'use client';

import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_IC_ERR,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

export function ProfessionalSection({ form, errors, onUpdate, onBlurValidate }: AddCandidateFormSectionBaseProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Professional Details" />
            <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Current Title</label>
                        <input
                            type="text"
                            value={form.current_title || ''}
                            onChange={(e) => onUpdate('current_title', e.target.value)}
                            placeholder="e.g. Software Engineer"
                            className={errors.current_title ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.current_title ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.current_title}</p>
                        ) : null}
                    </div>
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Current Company</label>
                        <input
                            type="text"
                            value={form.current_company || ''}
                            onChange={(e) => onUpdate('current_company', e.target.value)}
                            placeholder="e.g. Google"
                            className={errors.current_company ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.current_company ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.current_company}</p>
                        ) : null}
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Current Designation</label>
                        <input
                            type="text"
                            value={form.current_designation || ''}
                            onChange={(e) => onUpdate('current_designation', e.target.value)}
                            placeholder="e.g. Senior Engineer"
                            className={errors.current_designation ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.current_designation ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.current_designation}</p>
                        ) : null}
                    </div>
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Applying For</label>
                        <input
                            type="text"
                            value={form.designation_applied_for || ''}
                            onChange={(e) => onUpdate('designation_applied_for', e.target.value)}
                            placeholder="e.g. Backend Lead"
                            className={errors.designation_applied_for ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.designation_applied_for ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.designation_applied_for}</p>
                        ) : null}
                    </div>
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Industry designation</label>
                    <input
                        type="text"
                        value={form.industry_designation || ''}
                        onChange={(e) => onUpdate('industry_designation', e.target.value)}
                        placeholder="e.g. Senior Software Engineer"
                        className={errors.industry_designation ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.industry_designation ? (
                        <p className="mt-0.5 text-xs text-red-500">{errors.industry_designation}</p>
                    ) : null}
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Current Location</label>
                        <input
                            type="text"
                            value={form.current_location || ''}
                            onChange={(e) => onUpdate('current_location', e.target.value)}
                            placeholder="e.g. Mumbai, India"
                            className={errors.current_location ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.current_location ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.current_location}</p>
                        ) : null}
                    </div>
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Preferred Location</label>
                        <input
                            type="text"
                            value={form.preferred_location || ''}
                            onChange={(e) => onUpdate('preferred_location', e.target.value)}
                            placeholder="e.g. Bangalore"
                            className={errors.preferred_location ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.preferred_location ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.preferred_location}</p>
                        ) : null}
                    </div>
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Years of Experience</label>
                    <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={form.years_of_experience ?? ''}
                        onChange={(e) =>
                            onUpdate('years_of_experience', e.target.value ? Number(e.target.value) : undefined)
                        }
                        onBlur={() => onBlurValidate('years_of_experience')}
                        placeholder="e.g. 3.5"
                        className={errors.years_of_experience ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.years_of_experience ? (
                        <p className="mt-0.5 text-xs text-red-500">{errors.years_of_experience}</p>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
