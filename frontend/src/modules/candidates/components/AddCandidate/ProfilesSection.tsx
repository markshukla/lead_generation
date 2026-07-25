'use client';

import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_IC_ERR,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

export function ProfilesSection({ form, errors, onUpdate, onBlurValidate }: AddCandidateFormSectionBaseProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Online Profiles" />
            <div className="space-y-3">
                <div>
                    <label className={ADD_CANDIDATE_LC}>LinkedIn URL</label>
                    <input
                        type="url"
                        value={form.linkedin_url || ''}
                        onChange={(e) => onUpdate('linkedin_url', e.target.value)}
                        onBlur={() => onBlurValidate('linkedin_url')}
                        placeholder="https://linkedin.com/in/..."
                        className={errors.linkedin_url ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.linkedin_url ? (
                        <p className="mt-0.5 text-xs text-red-500">{errors.linkedin_url}</p>
                    ) : null}
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={ADD_CANDIDATE_LC}>GitHub URL</label>
                        <input
                            type="url"
                            value={form.github_url || ''}
                            onChange={(e) => onUpdate('github_url', e.target.value)}
                            onBlur={() => onBlurValidate('github_url')}
                            placeholder="https://github.com/..."
                            className={errors.github_url ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.github_url ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.github_url}</p>
                        ) : null}
                    </div>
                    <div>
                        <label className={ADD_CANDIDATE_LC}>Portfolio URL</label>
                        <input
                            type="url"
                            value={form.portfolio_url || ''}
                            onChange={(e) => onUpdate('portfolio_url', e.target.value)}
                            onBlur={() => onBlurValidate('portfolio_url')}
                            placeholder="https://portfolio.com"
                            className={errors.portfolio_url ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                        />
                        {errors.portfolio_url ? (
                            <p className="mt-0.5 text-xs text-red-500">{errors.portfolio_url}</p>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}
