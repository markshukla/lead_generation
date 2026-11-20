import type {
    ShortlistReportCandidateRow,
    ShortlistReportSummaryOptionId,
} from '@/modules/jobs/utils/shortlistReport';

type Props = {
    row: ShortlistReportCandidateRow;
    summaryOptionIds: ShortlistReportSummaryOptionId[];
};

/** Notes / Screening details appended under a candidate in the "Candidate Short Summary" section. */
export function ShortlistReportCandidateSummaryExtras({ row, summaryOptionIds }: Props) {
    const showNotes = summaryOptionIds.includes('notes');
    const showScreening = summaryOptionIds.includes('screening');
    if (!showNotes && !showScreening) return null;

    const notes = row.notes ?? [];
    const screening = row.screening ?? null;

    return (
        <ul className="shortlist-report-summary-outline shortlist-report-summary-extras">
            {showNotes ? (
                <li className="shortlist-report-summary-outline-item shortlist-report-summary-outline-section shortlist-report-summary-extra-box">
                    <span className="shortlist-report-summary-section-label shortlist-report-summary-extra-label">
                        Notes
                    </span>
                    {notes.length > 0 ? (
                        <ul className="shortlist-report-summary-nested shortlist-report-summary-notes-list">
                            {notes.map((note, index) => (
                                <li
                                    key={index}
                                    className="shortlist-report-summary-nested-item shortlist-report-summary-note"
                                >
                                    {note}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <span className="shortlist-report-summary-kv-value">No notes recorded.</span>
                    )}
                </li>
            ) : null}

            {showScreening ? (
                <li className="shortlist-report-summary-outline-item shortlist-report-summary-outline-section shortlist-report-summary-extra-box">
                    <span className="shortlist-report-summary-section-label shortlist-report-summary-extra-label">
                        Screening
                    </span>
                    {screening ? (
                        <>
                            {screening.round || screening.totalScore ? (
                                <div className="shortlist-report-summary-screening-meta">
                                    {screening.round ? (
                                        <span>
                                            <span className="shortlist-report-summary-kv-label">Round:</span>{' '}
                                            <span className="shortlist-report-summary-kv-value">{screening.round}</span>
                                        </span>
                                    ) : null}
                                    {screening.totalScore ? (
                                        <span>
                                            <span className="shortlist-report-summary-kv-label">Total Score:</span>{' '}
                                            <span className="shortlist-report-summary-kv-value">
                                                {screening.totalScore}
                                            </span>
                                        </span>
                                    ) : null}
                                </div>
                            ) : null}
                            <ol className="shortlist-report-summary-nested shortlist-report-summary-screening-list">
                                {screening.items.map((item, index) => (
                                    <li
                                        key={index}
                                        className="shortlist-report-summary-nested-item shortlist-report-summary-screening-item"
                                    >
                                        <div className="shortlist-report-summary-screening-question">
                                            <span className="shortlist-report-summary-kv-label shortlist-report-text-wrap">
                                                {item.question}
                                            </span>
                                            {item.score ? (
                                                <span className="shortlist-report-summary-screening-score">
                                                    {item.score}
                                                </span>
                                            ) : null}
                                        </div>
                                        <div className="shortlist-report-summary-kv-value shortlist-report-summary-screening-answer">
                                            {item.answer || 'No answer recorded'}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                        </>
                    ) : (
                        <span className="shortlist-report-summary-kv-value">No screening recorded.</span>
                    )}
                </li>
            ) : null}
        </ul>
    );
}
