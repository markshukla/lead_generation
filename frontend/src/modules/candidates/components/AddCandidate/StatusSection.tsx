'use client';

import { CANDIDATE_STATUS_OPTIONS } from '@/modules/candidates/candidateStatus';
import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_IC_ERR,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import { ADD_CANDIDATE_SOURCE_OPTIONS } from '@/modules/candidates/components/AddCandidate/addCandidateFormConstants';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';

export function StatusSection({ form, errors, onUpdate }: AddCandidateFormSectionBaseProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Status & Source" />
            <div className="grid grid-cols-2 gap-3">
                <div>
                    <label className={ADD_CANDIDATE_LC}>Status</label>
                    <select
                        value={form.status}
                        onChange={(e) => onUpdate('status', e.target.value)}
                        className={errors.status ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    >
                        {CANDIDATE_STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                    {errors.status ? <p className="mt-0.5 text-xs text-red-500">{errors.status}</p> : null}
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Source</label>
                    <select
                        value={form.source}
                        onChange={(e) => onUpdate('source', e.target.value)}
                        className={errors.source ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    >
                        {ADD_CANDIDATE_SOURCE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                    {errors.source ? <p className="mt-0.5 text-xs text-red-500">{errors.source}</p> : null}
                </div>
            </div>
        </div>
    );
}
