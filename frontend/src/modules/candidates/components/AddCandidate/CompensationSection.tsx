'use client';

import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_IC_ERR,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import type { AddCandidateFormSectionBaseProps } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';
import { todayDateInputValue } from '@/shared/validation/expectedJoiningDate';

export function CompensationSection({ form, errors, onUpdate, onBlurValidate }: AddCandidateFormSectionBaseProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Compensation" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                    <label className={ADD_CANDIDATE_LC}>Current CTC (Annual)</label>
                    <input
                        type="number"
                        min={0}
                        value={form.current_ctc ?? ''}
                        onChange={(e) => onUpdate('current_ctc', e.target.value ? Number(e.target.value) : undefined)}
                        onBlur={() => onBlurValidate('current_ctc')}
                        placeholder="e.g. 800000"
                        className={errors.current_ctc ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.current_ctc ? <p className="mt-0.5 text-xs text-red-500">{errors.current_ctc}</p> : null}
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Expected CTC (Annual)</label>
                    <input
                        type="number"
                        min={0}
                        value={form.expected_ctc ?? ''}
                        onChange={(e) => onUpdate('expected_ctc', e.target.value ? Number(e.target.value) : undefined)}
                        onBlur={() => onBlurValidate('expected_ctc')}
                        placeholder="e.g. 1000000"
                        className={errors.expected_ctc ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.expected_ctc ? (
                        <p className="mt-0.5 text-xs text-red-500">{errors.expected_ctc}</p>
                    ) : null}
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Notice Period</label>
                    <input
                        type="text"
                        value={form.notice_period || ''}
                        onChange={(e) => onUpdate('notice_period', e.target.value)}
                        placeholder="e.g. 30 Days"
                        className={errors.notice_period ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.notice_period ? (
                        <p className="mt-0.5 text-xs text-red-500">{errors.notice_period}</p>
                    ) : null}
                </div>
                <div>
                    <label className={ADD_CANDIDATE_LC}>Expected joining</label>
                    <input
                        type="date"
                        min={todayDateInputValue()}
                        value={form.expected_joining ? String(form.expected_joining).slice(0, 10) : ''}
                        onChange={(e) => onUpdate('expected_joining', e.target.value ? e.target.value : undefined)}
                        onBlur={() => onBlurValidate('expected_joining')}
                        className={errors.expected_joining ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                    />
                    {errors.expected_joining ? (
                        <p className="mt-0.5 text-xs text-red-500">{errors.expected_joining}</p>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
