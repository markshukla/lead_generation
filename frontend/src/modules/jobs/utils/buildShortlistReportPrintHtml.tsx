import { renderToStaticMarkup } from 'react-dom/server';
import { ShortlistReportPrintDocument } from '@/modules/jobs/components/shortlist-report/ShortlistReportPrintDocument';
import {
    SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS,
    SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    type ShortlistReportColumnId,
    type ShortlistReportSummaryOptionId,
    type ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';
import { measureShortlistPrintPages } from '@/modules/jobs/utils/shortlistReportPrintMeasure';

export async function buildShortlistReportPrintHtml(
    model: ShortlistStatusReportModel,
    visibleColumnIds: ShortlistReportColumnId[] = SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    summaryOptionIds: ShortlistReportSummaryOptionId[] = SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS,
): Promise<string> {
    const pages = model.candidates.length > 0 ? await measureShortlistPrintPages(model, visibleColumnIds) : undefined;
    return renderToStaticMarkup(
        <ShortlistReportPrintDocument
            model={model}
            pages={pages}
            visibleColumnIds={visibleColumnIds}
            summaryOptionIds={summaryOptionIds}
        />,
    );
}
