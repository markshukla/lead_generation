import { formatCtc } from '@/modules/benchpool/utils/formatters';
import { cn } from '@/lib/utils';
import {
    formatShortlistYearsOfExperience,
    SHORTLIST_REPORT_COLUMNS,
    type ShortlistReportCandidateRow,
    type ShortlistReportColumnDefinition,
    type ShortlistReportColumnId,
} from '@/modules/jobs/utils/shortlistReport';
import { getStatusChipDisplay } from '@/modules/jobs/utils/shortlistReportStatus';

type Props = {
    candidates: ShortlistReportCandidateRow[];
    visibleColumnIds: ShortlistReportColumnId[];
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

export function ShortlistReportCandidateTable({ candidates, visibleColumnIds }: Props) {
    const visibleColumnSet = new Set(visibleColumnIds);
    const visibleColumns = SHORTLIST_REPORT_COLUMNS.filter((column) => visibleColumnSet.has(column.id));

    const renderCell = (row: ShortlistReportCandidateRow, column: ShortlistReportColumnDefinition) => {
        switch (column.id) {
            case 'name':
                return row.name;
            case 'expectedSalary':
                return formatCtc(row.expectedSalary);
            case 'coreSkills':
                return row.coreSkills.length > 0 ? row.coreSkills.join(', ') : '—';
            case 'yearsOfExperience':
                return formatShortlistYearsOfExperience(row.yearsOfExperience);
            case 'email':
                return row.email;
            case 'status':
                return <StatusChip status={row.status} />;
            case 'coordinator':
                return row.coordinator;
            case 'atsScore':
                return row.atsScore;
            case 'phone':
                return row.phone;
            case 'location':
                return row.location;
            default:
                return '—';
        }
    };

    const getCellClassName = (column: ShortlistReportColumnDefinition) =>
        cn(
            column.className,
            column.id === 'status' ? null : 'shortlist-report-text-wrap',
        );

    if (visibleColumns.length === 0) {
        return (
            <div className="shortlist-report-table-wrap">
                <p className="shortlist-report-inline-empty">No columns selected.</p>
            </div>
        );
    }

    return (
        <div className="shortlist-report-table-wrap">
            <table className="shortlist-report-table">
                <thead>
                    <tr>
                        {visibleColumns.map((column) => (
                            <th key={column.id} scope="col" className={column.className}>
                                {column.label}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {candidates.map((row) => (
                        <tr key={row.id}>
                            {visibleColumns.map((column) => (
                                <td key={column.id} className={getCellClassName(column)}>
                                    {renderCell(row, column)}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
