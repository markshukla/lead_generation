import type { ShortlistReportCandidateRow } from '@/modules/jobs/utils/shortlistReport';
import type { ShortlistReportColumnId, ShortlistStatusReportModel } from '@/modules/jobs/utils/shortlistReport';
import { ShortlistReportHeader } from '@/modules/jobs/components/shortlist-report/ShortlistReportHeader';
import { ShortlistReportKpiGrid } from '@/modules/jobs/components/shortlist-report/ShortlistReportKpiGrid';
import { ShortlistReportCoordinatorBreakdown } from '@/modules/jobs/components/shortlist-report/ShortlistReportCoordinatorBreakdown';
import { ShortlistReportCandidateTable } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateTable';
import { ShortlistReportFooter } from '@/modules/jobs/components/shortlist-report/ShortlistReportFooter';

export type ShortlistPrintPageRenderOptions = {
    candidates: ShortlistReportCandidateRow[];
    showFullHeader: boolean;
    showInsights: boolean;
    pageNumber: number;
    totalPages: number;
};

type Props = {
    model: ShortlistStatusReportModel;
    page: ShortlistPrintPageRenderOptions;
    titleId?: string;
    visibleColumnIds: ShortlistReportColumnId[];
};

export function ShortlistReportPrintPage({ model, page, titleId, visibleColumnIds }: Props) {
    return (
        <article
            className="shortlist-report-sheet shortlist-report-print-page"
            aria-label={`Shortlist status report page ${page.pageNumber}`}
        >
            {page.showFullHeader ? <ShortlistReportHeader model={model} titleId={titleId} /> : null}

            {page.showInsights ? (
                <div className="shortlist-report-insights">
                    <ShortlistReportKpiGrid kpis={model.kpis} />
                    <ShortlistReportCoordinatorBreakdown breakdown={model.coordinatorBreakdown} />
                </div>
            ) : null}

            <section className="shortlist-report-candidates" aria-label="Candidate details">
                <h2 className="shortlist-report-section-title shortlist-report-section-title--table">
                    Candidates
                    {!page.showFullHeader ? (
                        <span className="shortlist-report-continuation-label"> (continued)</span>
                    ) : null}
                </h2>
                <ShortlistReportCandidateTable candidates={page.candidates} visibleColumnIds={visibleColumnIds} />
            </section>

            <ShortlistReportFooter model={model} pageNumber={page.pageNumber} totalPages={page.totalPages} />
        </article>
    );
}
