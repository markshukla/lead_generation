import { renderToStaticMarkup } from 'react-dom/server';
import { ShortlistReportPrintDocument } from '@/modules/jobs/components/shortlist-report/ShortlistReportPrintDocument';
import type { ShortlistStatusReportModel } from '@/modules/jobs/utils/shortlistReport';
import { measureShortlistPrintPages } from '@/modules/jobs/utils/shortlistReportPrintMeasure';

export async function buildShortlistReportPrintHtml(model: ShortlistStatusReportModel): Promise<string> {
    const pages = model.candidates.length > 0 ? await measureShortlistPrintPages(model) : undefined;
    return renderToStaticMarkup(<ShortlistReportPrintDocument model={model} pages={pages} />);
}
