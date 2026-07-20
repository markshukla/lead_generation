import type { ShortlistReportCandidateRow } from '@/modules/jobs/utils/shortlistReport';
import { getStatusChipDisplay } from '@/modules/jobs/utils/shortlistReportStatus';

type Props = {
    candidates: ShortlistReportCandidateRow[];
};

function StatusChip({ status }: { status: string }) {
    const { className, label } = getStatusChipDisplay(status);
    return (
        <span className={className}>
            <span className="shortlist-report-status-chip-dot" aria-hidden="true" />
            {label}
        </span>
    );
}

export function ShortlistReportCandidateTable({ candidates }: Props) {
    return (
        <div className="shortlist-report-table-wrap">
            <table className="shortlist-report-table">
                <thead>
                    <tr>
                        <th scope="col" className="shortlist-report-col-name">
                            Name
                        </th>
                        <th scope="col" className="shortlist-report-col-status">
                            Status
                        </th>
                        <th scope="col" className="shortlist-report-col-coordinator">
                            Coordinator
                        </th>
                        <th scope="col" className="shortlist-report-col-ats">
                            ATS Score
                        </th>
                        <th scope="col" className="shortlist-report-col-phone">
                            Phone
                        </th>
                        <th scope="col" className="shortlist-report-col-location">
                            Location
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {candidates.map((row) => (
                        <tr key={row.id}>
                            <td className="shortlist-report-col-name shortlist-report-text-wrap">{row.name}</td>
                            <td className="shortlist-report-col-status">
                                <StatusChip status={row.status} />
                            </td>
                            <td className="shortlist-report-col-coordinator shortlist-report-text-wrap">
                                {row.coordinator}
                            </td>
                            <td className="shortlist-report-col-ats">{row.atsScore}</td>
                            <td className="shortlist-report-col-phone shortlist-report-text-wrap">{row.phone}</td>
                            <td className="shortlist-report-col-location shortlist-report-text-wrap">
                                {row.location}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
