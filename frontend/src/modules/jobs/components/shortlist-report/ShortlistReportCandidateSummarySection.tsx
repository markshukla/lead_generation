import { cn } from '@/lib/utils';
import {
    formatShortlistCandidateSummaryDisplay,
    type ShortlistReportCandidateRow,
} from '@/modules/jobs/utils/shortlistReport';

type Props = {
    candidates: ShortlistReportCandidateRow[];
    className?: string;
};

export function ShortlistReportCandidateSummarySection({ candidates, className }: Props) {
    return (
        <section
            className={cn('shortlist-report-summary-section', className)}
            aria-label="Candidate short summary"
        >
            <h2 className="shortlist-report-summary-page-title">Candidate Short Summary</h2>
            <div className="shortlist-report-summary-list">
                {candidates.map((row) => (
                    <article key={row.id} className="shortlist-report-summary-block">
                        <h3 className="shortlist-report-summary-candidate-name">{row.name}</h3>
                        <p className="shortlist-report-summary-text">
                            {formatShortlistCandidateSummaryDisplay(row.shortSummary)}
                        </p>
                    </article>
                ))}
            </div>
        </section>
    );
}
