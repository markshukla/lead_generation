'use client';

import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { StatusDropdown, type StatusDropdownOption } from '@/components/ui/StatusDropdown';
import { CANDIDATE_STATUS_OPTIONS, statusConfigForApiValue } from '@/modules/candidates/candidateStatus';
import { usePatchCandidate } from '@/modules/candidates/hooks/usePatchCandidate';
import type { CreateCandidatePayload } from '@/modules/candidates/services/candidateService';

export type CandidateStatusSelectProps = {
    candidateId: number | string;
    status: string;
    className?: string;
    disabled?: boolean;
    /** When set, shortlisted status restores membership for this job (clears withdrawn). */
    shortlistJobId?: number;
    /** When set, any status change from a job-scoped surface bumps that job's updated_at. */
    pipelineJobId?: number;
    onPipelineChanged?: () => void;
    /** API status values to hide from the dropdown (current status still displays correctly). */
    excludeStatusValues?: readonly string[];
};

const CANDIDATE_DROPDOWN_OPTIONS: StatusDropdownOption[] = CANDIDATE_STATUS_OPTIONS.map((o) => {
    const cfg = statusConfigForApiValue(o.value);
    return {
        value: o.value,
        label: cfg.label,
        dot: cfg.dot,
        bg: cfg.bg,
        text: cfg.text,
    };
});

export function CandidateStatusSelect({
    candidateId,
    status,
    className,
    disabled = false,
    shortlistJobId,
    pipelineJobId,
    excludeStatusValues,
    onPipelineChanged,
}: CandidateStatusSelectProps) {
    const { mutate, isPending } = usePatchCandidate();
    const [optimistic, setOptimistic] = useState<string | null>(null);
    const displayValue =
        optimistic !== null && (status || '').toLowerCase() === optimistic.toLowerCase()
            ? status
            : (optimistic ?? status);

    const options = useMemo(() => {
        if (!excludeStatusValues?.length) return CANDIDATE_DROPDOWN_OPTIONS;
        const excluded = new Set(excludeStatusValues.map((value) => value.toLowerCase()));
        return CANDIDATE_DROPDOWN_OPTIONS.filter((option) => !excluded.has(option.value.toLowerCase()));
    }, [excludeStatusValues]);

    const resolveOption = useMemo(
        () => (value: string) => {
            const cfg = statusConfigForApiValue(value);
            return {
                value: value.toLowerCase(),
                label: cfg.label,
                dot: cfg.dot,
                bg: cfg.bg,
                text: cfg.text,
            };
        },
        [],
    );

    return (
        <StatusDropdown
            className={cn(className)}
            value={(displayValue || 'new').toLowerCase()}
            options={options}
            resolveOption={resolveOption}
            disabled={disabled}
            loading={isPending}
            ariaLabel="Candidate status"
            variant="badge"
            onChange={(next) => {
                const prev = (status || 'new').toLowerCase();
                if (next === prev) return;
                setOptimistic(next);
                const patchData: Partial<CreateCandidatePayload> = { status: next };
                if (shortlistJobId && next === 'shortlisted') {
                    patchData.shortlist_job_id = shortlistJobId;
                }
                if (pipelineJobId) {
                    patchData.pipeline_job_id = pipelineJobId;
                }
                mutate(
                    { id: candidateId, data: patchData },
                    {
                        onSuccess: () => {
                            setOptimistic(null);
                            onPipelineChanged?.();
                        },
                        onError: () => setOptimistic(null),
                    },
                );
            }}
        />
    );
}
