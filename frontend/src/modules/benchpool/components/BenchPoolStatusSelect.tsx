'use client';

import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { StatusDropdown, type StatusDropdownOption } from '@/components/ui/StatusDropdown';
import { CANDIDATE_STATUS_OPTIONS, statusConfigForApiValue } from '@/modules/candidates/candidateStatus';
import { usePatchBenchPoolCandidate } from '@/modules/benchpool/hooks/usePatchBenchPoolCandidate';
import type { BenchPoolWritablePayload } from '@/modules/benchpool/services/benchpoolService';

export type BenchPoolStatusSelectProps = {
    candidateId: number | string;
    status: string;
    className?: string;
    disabled?: boolean;
    excludeStatusValues?: readonly string[];
};

const BENCHPOOL_DROPDOWN_OPTIONS: StatusDropdownOption[] = CANDIDATE_STATUS_OPTIONS.map((o) => {
    const cfg = statusConfigForApiValue(o.value);
    return {
        value: o.value,
        label: cfg.label,
        dot: cfg.dot,
        bg: cfg.bg,
        text: cfg.text,
    };
});

export function BenchPoolStatusSelect({
    candidateId,
    status,
    className,
    disabled = false,
    excludeStatusValues,
}: BenchPoolStatusSelectProps) {
    const { mutate, isPending } = usePatchBenchPoolCandidate();
    const [optimistic, setOptimistic] = useState<string | null>(null);
    const displayValue =
        optimistic !== null && (status || '').toLowerCase() === optimistic.toLowerCase()
            ? status
            : (optimistic ?? status);

    const options = useMemo(() => {
        if (!excludeStatusValues?.length) return BENCHPOOL_DROPDOWN_OPTIONS;
        const excluded = new Set(excludeStatusValues.map((value) => value.toLowerCase()));
        return BENCHPOOL_DROPDOWN_OPTIONS.filter((option) => !excluded.has(option.value.toLowerCase()));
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
                const patchData: Partial<BenchPoolWritablePayload> = { status: next };
                mutate(
                    { id: candidateId, data: patchData },
                    {
                        onSuccess: () => setOptimistic(null),
                        onError: () => setOptimistic(null),
                    },
                );
            }}
        />
    );
}
