import type { ShortlistReportCandidateSummaryContent } from '@/modules/jobs/utils/shortlistReport';

type Props = {
    content: ShortlistReportCandidateSummaryContent;
};

export function ShortlistReportCandidateSummaryBody({ content }: Props) {
    const { roleLabel, currentRole, yearsOfExperience, skills, projects } = content;

    return (
        <ul className="shortlist-report-summary-outline">
            {currentRole ? (
                <li className="shortlist-report-summary-outline-item">
                    <span className="shortlist-report-summary-kv-label">{roleLabel}:</span>{' '}
                    <span className="shortlist-report-summary-kv-value">{currentRole}</span>
                </li>
            ) : null}

            {yearsOfExperience ? (
                <li className="shortlist-report-summary-outline-item">
                    <span className="shortlist-report-summary-kv-label">Years of Experience:</span>{' '}
                    <span className="shortlist-report-summary-kv-value">{yearsOfExperience}</span>
                </li>
            ) : null}

            {skills.length > 0 ? (
                <li className="shortlist-report-summary-outline-item shortlist-report-summary-skills-item">
                    <span className="shortlist-report-summary-kv-label">Core Skills:</span>{' '}
                    <span className="shortlist-report-summary-kv-value shortlist-report-text-wrap">
                        {skills.join(', ')}
                    </span>
                </li>
            ) : null}

            {projects.length > 0 ? (
                <li className="shortlist-report-summary-outline-item shortlist-report-summary-outline-section">
                    <span className="shortlist-report-summary-section-label">Projects:</span>
                    <ul className="shortlist-report-summary-nested shortlist-report-summary-project-list">
                        {projects.map((project, index) => (
                            <li
                                key={`${project.name}-${index}`}
                                className="shortlist-report-summary-nested-item shortlist-report-summary-project"
                            >
                                <div className="shortlist-report-summary-project-line shortlist-report-summary-project-title">
                                    <span className="shortlist-report-summary-kv-label">Project:</span>{' '}
                                    <span className="shortlist-report-summary-kv-value shortlist-report-text-wrap">
                                        {project.name}
                                    </span>
                                </div>
                                {project.description || project.technologies ? (
                                    <div className="shortlist-report-summary-project-details">
                                        {project.description ? (
                                            <div className="shortlist-report-summary-project-line">
                                                <span className="shortlist-report-summary-kv-label">Description:</span>{' '}
                                                <span className="shortlist-report-summary-kv-value shortlist-report-text-wrap">
                                                    {project.description}
                                                </span>
                                            </div>
                                        ) : null}
                                        {project.technologies ? (
                                            <div className="shortlist-report-summary-project-line">
                                                <span className="shortlist-report-summary-kv-label">Technologies:</span>{' '}
                                                <span className="shortlist-report-summary-kv-value shortlist-report-text-wrap">
                                                    {project.technologies}
                                                </span>
                                            </div>
                                        ) : null}
                                    </div>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                </li>
            ) : null}
        </ul>
    );
}
