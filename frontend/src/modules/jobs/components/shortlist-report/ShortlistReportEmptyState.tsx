type Props = {
    scopeLabel?: string;
};

export function ShortlistReportEmptyState({ scopeLabel }: Props) {
    return (
        <div className="shortlist-report-empty-state" role="status">
            <p className="shortlist-report-empty-title">No candidates available</p>
            <p className="shortlist-report-empty-message">
                {scopeLabel
                    ? `${scopeLabel} returned no candidates.`
                    : 'Current filters returned no candidates.'}
            </p>
        </div>
    );
}
