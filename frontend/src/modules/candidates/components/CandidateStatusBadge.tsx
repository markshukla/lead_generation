import { statusConfigForApiValue } from '@/modules/candidates/candidateStatus';

export function CandidateStatusBadge({ status }: { status: string }) {
    const cfg = statusConfigForApiValue(status);
    return (
        <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold ${cfg.bg} ${cfg.text}`}
        >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
            {cfg.label}
        </span>
    );
}
