import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShortlistReportCandidateSummaryBody } from '@/modules/jobs/components/shortlist-report/ShortlistReportCandidateSummaryBody';

describe('ShortlistReportCandidateSummaryBody', () => {
    it('renders comma-separated Core Skills and omits projects when none are available', () => {
        render(
            <ShortlistReportCandidateSummaryBody
                content={{
                    roleLabel: 'Role',
                    currentRole: 'Entry-level Software Engineer',
                    yearsOfExperience: '0 years',
                    skills: ['Python', 'JavaScript', 'React'],
                    projects: [],
                }}
            />,
        );

        expect(screen.getByText('Role:')).toBeInTheDocument();
        expect(screen.getByText('Entry-level Software Engineer')).toBeInTheDocument();
        expect(screen.getByText('Years of Experience:')).toBeInTheDocument();
        expect(screen.getByText('0 years')).toBeInTheDocument();
        expect(screen.getByText('Core Skills:')).toBeInTheDocument();
        expect(screen.getByText('Python, JavaScript, React')).toBeInTheDocument();
        expect(screen.queryByText('Projects:')).not.toBeInTheDocument();
    });

    it('renders project blocks with technologies when provided', () => {
        render(
            <ShortlistReportCandidateSummaryBody
                content={{
                    roleLabel: 'Current Role',
                    currentRole: 'Senior Backend Engineer',
                    yearsOfExperience: '7 years',
                    skills: ['Python', 'Django'],
                    projects: [
                        {
                            name: 'Lead Generation & Recruitment CRM',
                            description: 'Built backend APIs and hiring workflows.',
                            technologies: 'Python, Django, PostgreSQL, AWS',
                        },
                    ],
                }}
            />,
        );

        expect(screen.getByText('Projects:')).toBeInTheDocument();
        expect(screen.getByText('Lead Generation & Recruitment CRM')).toBeInTheDocument();
        expect(screen.getByText('Description:')).toBeInTheDocument();
        expect(screen.getByText('Built backend APIs and hiring workflows.')).toBeInTheDocument();
        expect(screen.getByText('Technologies:')).toBeInTheDocument();
        expect(screen.getByText('Python, Django, PostgreSQL, AWS')).toBeInTheDocument();
        expect(document.querySelector('.shortlist-report-summary-project-details')).toBeTruthy();
    });

    it('renders multiple projects and long comma-separated skills', () => {
        const longSkills = ['Python', 'JavaScript', 'React', 'MySQL', 'MongoDB', 'HTML', 'CSS', 'Tailwind'];
        const { container } = render(
            <ShortlistReportCandidateSummaryBody
                content={{
                    roleLabel: 'Current Role',
                    currentRole: 'Senior Backend Engineer',
                    yearsOfExperience: '7 years',
                    skills: longSkills,
                    projects: [
                        {
                            name: 'Lead Generation CRM',
                            description: 'Built backend APIs.',
                            technologies: 'Python, Django, PostgreSQL',
                        },
                        {
                            name: 'Candidate ATS Platform',
                            description: 'Resume processing system.',
                            technologies: 'Python, Django',
                        },
                    ],
                }}
            />,
        );

        expect(screen.getByText(longSkills.join(', '))).toBeInTheDocument();
        expect(screen.getByText('Candidate ATS Platform')).toBeInTheDocument();
        expect(container.querySelectorAll('.shortlist-report-summary-project-details')).toHaveLength(2);
    });
});
