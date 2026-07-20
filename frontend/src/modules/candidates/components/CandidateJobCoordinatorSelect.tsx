'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { SearchableCoordinatorSelect } from '@/components/ui/SearchableCoordinatorSelect';
import { getApiError } from '@/lib/apiUtils';
import {
    candidateService,
    type Candidate,
} from '@/modules/candidates/services/candidateService';
import type { JobOwner } from '@/modules/jobs/services/jobsService';

export type CandidateJobCoordinatorSelectProps = {
    candidateId: number | string;
    jobId: number;
    coordinator?: JobOwner | null;
    coordinatorOptions: JobOwner[];
    coordinatorsLoading?: boolean;
    disabled?: boolean;
    className?: string;
    onUpdated?: (candidateId: number, coordinator: JobOwner | null) => void;
};

export function CandidateJobCoordinatorSelect({
    candidateId,
    jobId,
    coordinator = null,
    coordinatorOptions,
    coordinatorsLoading = false,
    disabled = false,
    className,
    onUpdated,
}: CandidateJobCoordinatorSelectProps) {
    const [optimisticCoordinator, setOptimisticCoordinator] = useState<JobOwner | null | undefined>(
        undefined,
    );
    const [saving, setSaving] = useState(false);

    const displayCoordinator = optimisticCoordinator === undefined ? coordinator : optimisticCoordinator;

    const handleChange = useCallback(
        async (_coordinatorId: number, nextCoordinator: JobOwner) => {
            const numericCandidateId = Number(candidateId);
            if (!Number.isFinite(numericCandidateId) || !Number.isFinite(jobId)) return;

            setOptimisticCoordinator(nextCoordinator);
            setSaving(true);
            try {
                const result = await candidateService.reassignCandidateCoordinator(numericCandidateId, {
                    job_description_id: jobId,
                    candidate_coordinator_id: nextCoordinator.id,
                });
                setOptimisticCoordinator(result.candidate_coordinator);
                onUpdated?.(numericCandidateId, result.candidate_coordinator);
                toast.success('Candidate coordinator updated successfully.');
            } catch (error) {
                setOptimisticCoordinator(undefined);
                toast.error(getApiError(error) || 'Failed to update candidate coordinator.');
            } finally {
                setSaving(false);
            }
        },
        [candidateId, jobId, onUpdated],
    );

    return (
        <SearchableCoordinatorSelect
            className={className}
            value={displayCoordinator}
            options={coordinatorOptions}
            onChange={handleChange}
            disabled={disabled}
            loading={coordinatorsLoading}
            saving={saving}
            ariaLabel="Candidate coordinator"
        />
    );
}

export function patchCandidateCoordinatorInList(
    candidates: Candidate[],
    candidateId: number,
    coordinator: JobOwner | null,
): Candidate[] {
    return candidates.map((candidate) => {
        if (Number(candidate.id) !== candidateId) return candidate;
        return {
            ...candidate,
            candidate_coordinator: coordinator,
        };
    });
}
