import { cn } from '@/lib/utils';
import { ShortlistReportCandidateSummaryBody } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummaryBody';
import {
    buildShortlistReportCandidateSummaryContent,
    SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE,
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
                {candidates.map((row) => {
                    const content = buildShortlistReportCandidateSummaryContent(row);
                    return (
                        <article key={row.id} className="shortlist-report-summary-block">
                            <h3 className="shortlist-report-summary-candidate-name">{row.name}</h3>
                            {content ? (
                                <ShortlistReportCandidateSummaryBody content={content} />
                            ) : (
                                <p className="shortlist-report-summary-text">
                                    {SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE}
                                </p>
                            )}
                        </article>
                    );
                })}
            </div>
        </section>
    );
}
