import type { ShortlistStatusSummaryRow } from '@/modules/jobs/utils/shortlistReport';
import { getStatusChipDisplay } from '@/modules/jobs/utils/shortlistReportStatus';

type Props = {
    statusSummary: ShortlistStatusSummaryRow[];
};

function StatusChip({ status }: { status: string }) {
    const { className, label } = getStatusChipDisplay(status);
    return (
        <span className={className}>
            <span className="shortlist-report-status-chip-dot" aria-hidden="true" />
            {label}
        </span>
    );
}

export function ShortlistReportStatusChips({ statusSummary }: Props) {
    return (
        <section className="shortlist-report-status-section" aria-label="Status summary">
            <h2 className="shortlist-report-section-title">Status Summary</h2>
            {statusSummary.length === 0 ? (
                <p className="shortlist-report-inline-empty">No status data available.</p>
            ) : (
                <div className="shortlist-report-status-grid">
                    {statusSummary.map((row) => (
                        <div key={row.label} className="shortlist-report-status-card">
                            <StatusChip status={row.label} />
                            <strong className="shortlist-report-status-count">{row.count}</strong>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
