'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CANDIDATE_STATUS_OPTIONS, statusConfigForApiValue } from '@/modules/candidates/candidateStatus';
import { usePatchCandidate } from '@/modules/candidates/hooks/usePatchCandidate';

export type CandidateStatusSelectProps = {
    candidateId: number | string;
    status: string;
    className?: string;
    disabled?: boolean;
};

export function CandidateStatusSelect({
    candidateId,
    status,
    className,
    disabled = false,
}: CandidateStatusSelectProps) {
    const { mutate, isPending } = usePatchCandidate();
    const [optimistic, setOptimistic] = useState<string | null>(null);
    const displayValue = optimistic ?? status;
    const cfg = statusConfigForApiValue(displayValue);

    useEffect(() => {
        if (optimistic !== null && (status || '').toLowerCase() === optimistic.toLowerCase()) {
            setOptimistic(null);
        }
    }, [status, optimistic]);

    return (
        <div className={cn('relative inline-flex min-w-[7.5rem] max-w-full items-center', className)}>
            <select
                value={(displayValue || 'new').toLowerCase()}
                disabled={disabled || isPending}
                onChange={(e) => {
                    const next = e.target.value;
                    const prev = (status || 'new').toLowerCase();
                    if (next === prev) return;
                    setOptimistic(next);
                    mutate(
                        { id: candidateId, data: { status: next } },
                        {
                            onSuccess: () => setOptimistic(null),
                            onError: () => setOptimistic(null),
                        },
                    );
                }}
                className={cn(
                    'w-full cursor-pointer appearance-none rounded-md py-1 pl-2 pr-7 text-[11px] font-semibold',
                    'border border-transparent text-transparent outline-none focus:ring-2 focus:ring-purple-500/30',
                    'disabled:cursor-not-allowed disabled:opacity-70',
                    cfg.bg,
                )}
                aria-label="Candidate status"
            >
                {CANDIDATE_STATUS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
            <span
                className={cn(
                    'pointer-events-none absolute left-2 top-1/2 -translate-y-1/2',
                    'inline-flex items-center gap-1.5 text-[11px] font-semibold',
                    cfg.text,
                )}
                aria-hidden
            >
                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', cfg.dot)} />
                {cfg.label}
            </span>
            {isPending && (
                <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-500" aria-hidden />
                </span>
            )}
        </div>
    );
}
