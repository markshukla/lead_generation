import {
    SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS,
    SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    type ShortlistReportColumnId,
    type ShortlistReportSummaryOptionId,
    type ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';
import type { ShortlistPrintPageSlice } from '@/modules/jobs/utils/shortlistReportPrintLayout';
import { ShortlistReportPrintPage } from '@/modules/jobs/components/shortlist-report/ShortlistReportPrintPage';
import { ShortlistReportHeader } from '@/modules/jobs/components/shortlist-report/ShortlistReportHeader';
import { ShortlistReportEmptyState } from '@/modules/jobs/components/shortlist-report/ShortlistReportEmptyState';
import { ShortlistReportFooter } from '@/modules/jobs/components/shortlist-report/ShortlistReportFooter';
import { ShortlistReportCandidateSummarySection } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummarySection';

type Props = {
    model: ShortlistStatusReportModel;
    titleId?: string;
    pages?: ShortlistPrintPageSlice[];
    visibleColumnIds?: ShortlistReportColumnId[];
    summaryOptionIds?: ShortlistReportSummaryOptionId[];
};

export function ShortlistReportPrintDocument({
    model,
    titleId,
    pages,
    visibleColumnIds = SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    summaryOptionIds = SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS,
}: Props) {
    const hasCandidates = model.candidates.length > 0;

    if (!hasCandidates) {
        return (
            <article className="shortlist-report-sheet shortlist-report-print-page" aria-label="Shortlist status report">
                <ShortlistReportHeader model={model} titleId={titleId} />
                <ShortlistReportEmptyState scopeLabel={model.scopeLabel} />
                <ShortlistReportFooter model={model} pageNumber={1} totalPages={1} />
            </article>
        );
    }

    if (!pages || pages.length === 0) {
        throw new Error('Print pagination is required when candidates are present.');
    }

    return (
        <div className="shortlist-report-print-document">
            {pages.map((page) => (
                <ShortlistReportPrintPage
                    key={page.pageIndex}
                    model={model}
                    titleId={titleId}
                    visibleColumnIds={visibleColumnIds}
                    page={{
                        candidates: page.candidates,
                        showFullHeader: page.showFullHeader,
                        showInsights: page.showInsights,
                        pageNumber: page.pageIndex + 1,
                        totalPages: page.totalPages,
                    }}
                />
            ))}
            <article
                className="shortlist-report-sheet shortlist-report-print-page shortlist-report-summary-print-page"
                aria-label="Candidate short summary"
            >
                <ShortlistReportCandidateSummarySection
                    candidates={model.candidates}
                    summaryOptionIds={summaryOptionIds}
                />
                <ShortlistReportFooter model={model} />
            </article>
        </div>
    );
}
