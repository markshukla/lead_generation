import { User } from 'lucide-react';
import type { ShortlistCoordinatorBreakdownRow } from '@/modules/jobs/utils/shortlistReport';

type Props = {
    breakdown: ShortlistCoordinatorBreakdownRow[];
};

export function ShortlistReportCoordinatorBreakdown({ breakdown }: Props) {
    return (
        <section className="shortlist-report-coordinator-section" aria-label="Coordinator workload">
            <h2 className="shortlist-report-section-title">Coordinator Summary</h2>
            {breakdown.length === 0 ? (
                <p className="shortlist-report-inline-empty">No coordinator assignments.</p>
            ) : (
                <ul className="shortlist-report-coordinator-list">
                    {breakdown.map((row) => (
                        <li key={row.label} className="shortlist-report-coordinator-item">
                            <span className="shortlist-report-coordinator-avatar" aria-hidden="true">
                                <User className="shortlist-report-coordinator-avatar-icon" />
                            </span>
                            <span className="shortlist-report-coordinator-name shortlist-report-text-wrap">
                                {row.label}
                            </span>
                            <span className="shortlist-report-coordinator-leader" aria-hidden="true" />
                            <span className="shortlist-report-coordinator-count">{row.count}</span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
