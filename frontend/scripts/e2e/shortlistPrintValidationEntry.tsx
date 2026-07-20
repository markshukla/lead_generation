import { buildShortlistReportPrintHtml } from '@/modules/jobs/utils/buildShortlistReportPrintHtml';
import { buildPrintHtmlDocument } from '@/shared/print/printDocument';
import { SHORTLIST_REPORT_TITLE } from '@/modules/jobs/utils/shortlistReport';
import {
    SHORTLIST_REPORT_PAGE_CONFIG,
    SHORTLIST_REPORT_STYLES,
} from '@/modules/jobs/styles/shortlistReportStyles';
import type { ShortlistStatusReportModel } from '@/modules/jobs/utils/shortlistReport';

export async function buildShortlistPrintDocumentForValidation(model: ShortlistStatusReportModel): Promise<string> {
    const bodyHtml = await buildShortlistReportPrintHtml(model);
    return buildPrintHtmlDocument({
        title: SHORTLIST_REPORT_TITLE,
        bodyHtml,
        styles: SHORTLIST_REPORT_STYLES,
        page: SHORTLIST_REPORT_PAGE_CONFIG,
    });
}

export async function run(datasetKey: string, model: ShortlistStatusReportModel) {
    const documentHtml = await buildShortlistPrintDocumentForValidation(model);
    return { datasetKey, documentHtml, candidateCount: model.candidates.length };
}

if (typeof window !== 'undefined') {
    (window as unknown as { ShortlistPrintE2ERunner?: { run: typeof run } }).ShortlistPrintE2ERunner = { run };
}
