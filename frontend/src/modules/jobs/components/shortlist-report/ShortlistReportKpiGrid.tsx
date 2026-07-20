import {
    CalendarCheck,
    CheckSquare,
    Star,
    UserCheck,
    UserPlus,
    Users,
    UserX,
    XCircle,
    type LucideIcon,
} from 'lucide-react';
import type { ShortlistReportKpi } from '@/modules/jobs/utils/shortlistReport';

const KPI_ICONS: Record<string, LucideIcon> = {
    total: Users,
    shortlisted: Star,
    interview: CalendarCheck,
    rejected: XCircle,
    new: UserPlus,
    selected: CheckSquare,
    assigned: UserCheck,
    unassigned: UserX,
};

type Props = {
    kpis: ShortlistReportKpi[];
};

export function ShortlistReportKpiGrid({ kpis }: Props) {
    if (kpis.length === 0) return null;

    return (
        <section className="shortlist-report-kpi-section" aria-label="Summary metrics">
            <div className="shortlist-report-kpi-grid">
                {kpis.map((kpi) => {
                    const Icon = KPI_ICONS[kpi.key] ?? Users;
                    return (
                        <div
                            key={kpi.key}
                            className={`shortlist-report-kpi-card shortlist-report-kpi-card--${kpi.key}`}
                        >
                            <div className="shortlist-report-kpi-icon" aria-hidden="true">
                                <Icon className="shortlist-report-kpi-icon-svg" />
                            </div>
                            <div className="shortlist-report-kpi-content">
                                <span className="shortlist-report-kpi-count">{kpi.count}</span>
                                <span className="shortlist-report-kpi-label">{kpi.label}</span>
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
