'use client';

import {
    ADD_CANDIDATE_IC,
    ADD_CANDIDATE_IC_ERR,
    ADD_CANDIDATE_LC,
    AddCandidateSectionTitle,
} from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';

type AdditionalInformationSectionProps = {
    value: string;
    onChange: (value: string) => void;
    error?: string;
    disabled?: boolean;
};

export function AdditionalInformationSection({
    value,
    onChange,
    error,
    disabled = false,
}: AdditionalInformationSectionProps) {
    return (
        <div>
            <AddCandidateSectionTitle title="Additional Information" />
            <div>
                <label htmlFor="benchpool-additional-information" className={ADD_CANDIDATE_LC}>
                    Additional Information
                </label>
                <textarea
                    id="benchpool-additional-information"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    disabled={disabled}
                    rows={4}
                    placeholder="e.g. Available immediately, open to relocation, bench notes…"
                    className={error ? ADD_CANDIDATE_IC_ERR : ADD_CANDIDATE_IC}
                />
                {error ? <p className="mt-0.5 text-xs text-red-500">{error}</p> : null}
            </div>
        </div>
    );
}
