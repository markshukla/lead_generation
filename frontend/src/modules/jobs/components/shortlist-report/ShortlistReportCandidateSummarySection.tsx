import { cn } from '@/lib/utils';
import { ShortlistReportCandidateSummaryBody } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummaryBody';
import { ShortlistReportCandidateSummaryExtras } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummaryExtras';
import {
    buildShortlistReportCandidateSummaryContent,
    SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE,
    type ShortlistReportCandidateRow,
    type ShortlistReportSummaryOptionId,
} from '@/modules/jobs/utils/shortlistReport';

type Props = {
    candidates: ShortlistReportCandidateRow[];
    className?: string;
    /** Extra details (Notes / Screening) to show under each candidate. */
    summaryOptionIds?: ShortlistReportSummaryOptionId[];
};

export function ShortlistReportCandidateSummarySection({ candidates, className, summaryOptionIds = [] }: Props) {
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
                            <ShortlistReportCandidateSummaryExtras row={row} summaryOptionIds={summaryOptionIds} />
                        </article>
                    );
                })}
            </div>
        </section>
    );
}
