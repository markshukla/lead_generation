'use client';

import { forwardRef, useMemo } from 'react';
import type { ShortlistStatusReportModel } from '@/modules/jobs/utils/shortlistReport';
import { ShortlistReportHeader } from '@/modules/jobs/components/shortlist-report/ShortlistReportHeader';
import { ShortlistReportKpiGrid } from '@/modules/jobs/components/shortlist-report/ShortlistReportKpiGrid';
import { ShortlistReportCoordinatorBreakdown } from '@/modules/jobs/components/shortlist-report/ShortlistReportCoordinatorBreakdown';
import { ShortlistReportCandidateTable } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateTable';
import { ShortlistReportEmptyState } from '@/modules/jobs/components/shortlist-report/ShortlistReportEmptyState';
import { ShortlistReportFooter } from '@/modules/jobs/components/shortlist-report/ShortlistReportFooter';
import { ShortlistReportCandidateSummarySection } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummarySection';
import {
    SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS,
    SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    type ShortlistReportColumnId,
    type ShortlistReportSummaryOptionId,
} from '@/modules/jobs/utils/shortlistReport';
import {
    SHORTLIST_REPORT_PAGE_CONFIG,
    SHORTLIST_REPORT_STYLES,
} from '@/modules/jobs/styles/shortlistReportStyles';
import { composePrintStyles } from '@/shared/print';

type Props = {
    model: ShortlistStatusReportModel;
    titleId?: string;
    previewMode?: boolean;
    visibleColumnIds?: ShortlistReportColumnId[];
    summaryOptionIds?: ShortlistReportSummaryOptionId[];
};

export const ShortlistStatusReportSheet = forwardRef<HTMLDivElement, Props>(function ShortlistStatusReportSheet(
    {
        model,
        titleId,
        previewMode = false,
        visibleColumnIds = SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
        summaryOptionIds = SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS,
    },
    ref,
) {
    const previewStyles = useMemo(
        () => composePrintStyles(SHORTLIST_REPORT_PAGE_CONFIG, SHORTLIST_REPORT_STYLES),
        [],
    );

    const sheetClassName = previewMode
        ? 'shortlist-report-sheet shortlist-report-sheet--preview'
        : 'shortlist-report-sheet';

    const hasCandidates = model.candidates.length > 0;

    return (
        <>
            <style>{previewStyles}</style>
            <div ref={ref} className="shortlist-report-view">
                <article className={sheetClassName} aria-label="Shortlist status report">
                    <ShortlistReportHeader model={model} titleId={titleId} />

                    {model.showOverflowWarning ? (
                        <p className="shortlist-report-warning" role="status">
                            Large shortlist detected. The printed report may span multiple pages.
                        </p>
                    ) : null}

                    {hasCandidates ? (
                        <>
                            <div className="shortlist-report-insights">
                                <ShortlistReportKpiGrid kpis={model.kpis} />
                                <ShortlistReportCoordinatorBreakdown breakdown={model.coordinatorBreakdown} />
                            </div>

                            <section className="shortlist-report-candidates" aria-label="Candidate details">
                                <h2 className="shortlist-report-section-title shortlist-report-section-title--table">
                                    Candidates
                                </h2>
                                <ShortlistReportCandidateTable
                                    candidates={model.candidates}
                                    visibleColumnIds={visibleColumnIds}
                                />
                            </section>
                        </>
                    ) : (
                        <ShortlistReportEmptyState scopeLabel={model.scopeLabel} />
                    )}

                    <ShortlistReportFooter model={model} />
                </article>

                {hasCandidates ? (
                    <article
                        className={`${sheetClassName} shortlist-report-summary-sheet`}
                        aria-label="Candidate short summary"
                    >
                        <ShortlistReportCandidateSummarySection
                            candidates={model.candidates}
                            summaryOptionIds={summaryOptionIds}
                        />
                        <ShortlistReportFooter model={model} />
                    </article>
                ) : null}
            </div>
        </>
    );
});
