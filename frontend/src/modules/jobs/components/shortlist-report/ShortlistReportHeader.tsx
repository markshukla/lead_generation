import { Calendar, FileText } from 'lucide-react';
import type { ShortlistStatusReportModel } from '@/modules/jobs/utils/shortlistReport';

type Props = {
    model: ShortlistStatusReportModel;
    titleId?: string;
};

export function ShortlistReportHeader({ model, titleId }: Props) {
    return (
        <header className="shortlist-report-header">
            <div className="shortlist-report-title-row">
                <span className="shortlist-report-title-icon" aria-hidden="true">
                    <FileText className="shortlist-report-title-icon-svg" />
                </span>
                <h1 id={titleId} className="shortlist-report-title">
                    {model.reportTitle}
                </h1>
            </div>
            <dl className="shortlist-report-meta">
                <div className="shortlist-report-meta-item">
                    <dt>Company</dt>
                    <dd className="shortlist-report-text-wrap">{model.companyName}</dd>
                </div>
                <div className="shortlist-report-meta-item">
                    <dt>Job</dt>
                    <dd className="shortlist-report-text-wrap">{model.jobTitle}</dd>
                </div>
                <div className="shortlist-report-meta-item">
                    <dt>Job Owner</dt>
                    <dd className="shortlist-report-text-wrap">
                        {model.jobOwnerLabel}
                        {model.jobOwnerEmail ? (
                            <span className="shortlist-report-meta-secondary"> · {model.jobOwnerEmail}</span>
                        ) : null}
                    </dd>
                </div>
                <div className="shortlist-report-meta-item">
                    <dt>Generated</dt>
                    <dd className="shortlist-report-meta-generated">
                        <Calendar className="shortlist-report-meta-icon" aria-hidden="true" />
                        <span>{model.generatedAtLabel}</span>
                    </dd>
                </div>
                <div className="shortlist-report-meta-item">
                    <dt>Candidates</dt>
                    <dd className="shortlist-report-meta-highlight">{model.totalCandidates}</dd>
                </div>
                <div className="shortlist-report-meta-item">
                    <dt>Scope</dt>
                    <dd className="shortlist-report-text-wrap">{model.scopeLabel}</dd>
                </div>
            </dl>
        </header>
    );
}
