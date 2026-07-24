import { statusConfigForApiValue } from '@/modules/candidates/candidateStatus';
import { cn } from '@/lib/utils';

export function StatusBadge({ status, className }: { status: string; className?: string }) {
    const cfg = statusConfigForApiValue(status);
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                cfg.bg,
                cfg.text,
                className,
            )}
        >
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', cfg.dot)} />
            {cfg.label}
        </span>
    );
}
