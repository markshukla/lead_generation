import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Candidate } from '@/modules/candidates/services/candidateService';
import type { Job } from '@/modules/jobs/services/jobsService';
import { candidateService } from '@/modules/candidates/services/candidateService';
import {
    SHORTLIST_REPORT_COLUMNS,
    SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS,
    SHORTLIST_REPORT_OVERFLOW_THRESHOLD,
    SHORTLIST_REPORT_TITLE,
    aggregateCoordinatorBreakdown,
    aggregateCoordinatorCounts,
    aggregateStatusSummary,
    buildReportKpis,
    buildShortlistReportCandidateSummaryContent,
    formatShortlistYearsOfExperienceDuration,
    parseProjectsFromShortSummary,
    resolveShortlistSummaryCurrentRole,
    buildShortlistStatusReportModel,
    formatShortlistAtsScore,
    formatShortlistCandidateSummaryDisplay,
    mapCandidateToReportRow,
    parseShortSummaryToBullets,
    resolveShortlistReportCandidates,
    SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE,
} from '@/modules/jobs/utils/shortlistReport';

vi.mock('@/modules/candidates/services/candidateService', () => ({
    candidateService: {
        getCandidates: vi.fn(),
    },
}));

function makeCandidate(overrides: Partial<Candidate> & { id: number }): Candidate {
    return {
        ...overrides,
        id: overrides.id,
        full_name: overrides.full_name ?? `Candidate ${overrides.id}`,
        primary_email: overrides.primary_email ?? `c${overrides.id}@example.com`,
        status: overrides.status ?? 'New',
        phone: overrides.phone ?? null,
        current_location: overrides.current_location ?? null,
        job_ats_score: overrides.job_ats_score ?? null,
        expected_salary: overrides.expected_salary ?? overrides.expected_ctc ?? null,
        skills: overrides.skills ?? [],
        candidate_coordinator: overrides.candidate_coordinator ?? null,
    } as Candidate;
}

function makeJob(overrides?: Partial<Job>): Job {
    return {
        id: 42,
        client_job_designation: 'Software Engineer',
        industry_designation: null,
        job_location: 'Remote',
        owner: {
            id: 7,
            first_name: 'Alex',
            last_name: 'Owner',
            email: 'alex@company.com',
        },
        lead: {
            company_name: 'Acme Corp',
        },
        ...overrides,
    } as Job;
}

describe('shortlist report utilities', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('aggregates status counts in display order', () => {
        const candidates = [
            makeCandidate({ id: 1, status: 'Rejected' }),
            makeCandidate({ id: 2, status: 'New' }),
            makeCandidate({ id: 3, status: 'New' }),
            makeCandidate({ id: 4, status: 'Interview L1' }),
        ];
        expect(aggregateStatusSummary(candidates)).toEqual([
            { label: 'New', count: 2 },
            { label: 'Interview L1', count: 1 },
            { label: 'Rejected', count: 1 },
        ]);
    });

    it('aggregates coordinator breakdown by name', () => {
        const candidates = [
            makeCandidate({
                id: 1,
                candidate_coordinator: {
                    id: 10,
                    first_name: 'John',
                    last_name: 'Smith',
                    email: 'john@company.com',
                },
            }),
            makeCandidate({
                id: 2,
                candidate_coordinator: {
                    id: 10,
                    first_name: 'John',
                    last_name: 'Smith',
                    email: 'john@company.com',
                },
            }),
            makeCandidate({ id: 3, candidate_coordinator: null }),
        ];
        expect(aggregateCoordinatorBreakdown(candidates)).toEqual([
            { label: 'John Smith', count: 2 },
            { label: 'Unassigned', count: 1 },
        ]);
    });

    it('builds KPI metrics from aggregated data', () => {
        const kpis = buildReportKpis({
            totalCandidates: 4,
            statusSummary: [
                { label: 'New', count: 2 },
                { label: 'Shortlisted', count: 1 },
                { label: 'Interview L1', count: 1 },
            ],
            assignedCoordinators: 3,
            unassignedCoordinators: 1,
            selectionMode: 'selected',
            selectedCount: 4,
        });
        expect(kpis).toEqual([
            { key: 'total', label: 'Total Candidates', count: 4 },
            { key: 'shortlisted', label: 'Shortlisted', count: 1 },
            { key: 'interview', label: 'Interview', count: 1 },
            { key: 'rejected', label: 'Rejected', count: 0 },
            { key: 'new', label: 'New', count: 2 },
            { key: 'selected', label: 'Selected', count: 4 },
            { key: 'assigned', label: 'Assigned Coordinators', count: 3 },
            { key: 'unassigned', label: 'Unassigned Coordinators', count: 1 },
        ]);
    });

    it('aggregates coordinator assigned and unassigned counts', () => {
        const candidates = [
            makeCandidate({
                id: 1,
                candidate_coordinator: {
                    id: 10,
                    first_name: 'Rahul',
                    last_name: 'Sharma',
                    email: 'rahul@company.com',
                },
            }),
            makeCandidate({ id: 2, candidate_coordinator: null }),
            makeCandidate({
                id: 3,
                candidate_coordinator: {
                    id: 11,
                    first_name: 'Dhiraj',
                    last_name: 'Pandey',
                    email: 'dp@gmail.com',
                },
            }),
        ];
        expect(aggregateCoordinatorCounts(candidates)).toEqual({
            assignedCoordinators: 2,
            unassignedCoordinators: 1,
        });
    });

    it('builds report model for selected candidates', () => {
        const job = makeJob();
        const candidates = [
            makeCandidate({
                id: 1,
                full_name: 'Dheeraj',
                status: 'New',
                primary_email: 'dheeraj@example.com',
                phone: '9999999999',
                current_location: 'Pune',
                expected_salary: 1200000,
                skills: ['React', 'TypeScript'],
                job_ats_score: 52,
                candidate_coordinator: {
                    id: 10,
                    first_name: 'dp',
                    last_name: 'pandey',
                    email: 'dp@gmail.com',
                },
            }),
        ];
        const generatedAt = new Date('2026-07-17T06:18:00.000Z');
        const model = buildShortlistStatusReportModel({
            job,
            candidates,
            selectionMode: 'selected',
            selectedCount: 1,
            generatedAt,
        });

        expect(model.reportTitle).toBe(SHORTLIST_REPORT_TITLE);
        expect(model.companyName).toBe('Acme Corp');
        expect(model.jobTitle).toBe('Software Engineer');
        expect(model.jobOwnerLabel).toBe('Alex Owner');
        expect(model.jobOwnerEmail).toBe('alex@company.com');
        expect(model.jobId).toBe(42);
        expect(model.scopeLabel).toBe('1 selected candidate');
        expect(model.totalCandidates).toBe(1);
        expect(model.selectionMode).toBe('selected');
        expect(model.selectedCount).toBe(1);
        expect(model.statusSummary).toEqual([{ label: 'New', count: 1 }]);
        expect(model.coordinatorBreakdown).toEqual([{ label: 'dp pandey', count: 1 }]);
        expect(model.kpis.some((kpi) => kpi.key === 'selected')).toBe(true);
        expect(model.assignedCoordinators).toBe(1);
        expect(model.unassignedCoordinators).toBe(0);
        expect(model.candidates[0]).toEqual({
            id: 1,
            name: 'Dheeraj',
            email: 'dheeraj@example.com',
            status: 'New',
            coordinator: 'dp pandey',
            atsScore: '52',
            phone: '9999999999',
            location: 'Pune',
            expectedSalary: 1200000,
            coreSkills: ['React', 'TypeScript'],
            shortSummary: '',
            currentTitle: '',
            currentCompany: '',
            yearsOfExperience: null,
        });
        expect(model.showOverflowWarning).toBe(false);
    });

    it('builds report model for all candidates when none selected', () => {
        const model = buildShortlistStatusReportModel({
            job: makeJob(),
            candidates: [
                makeCandidate({ id: 1 }),
                makeCandidate({ id: 2, status: 'Shortlisted' }),
            ],
            selectionMode: 'all',
        });
        expect(model.selectionMode).toBe('all');
        expect(model.selectedCount).toBeNull();
        expect(model.totalCandidates).toBe(2);
    });

    it('builds empty report model', () => {
        const model = buildShortlistStatusReportModel({
            job: makeJob({ owner: null }),
            candidates: [],
            selectionMode: 'all',
        });
        expect(model.totalCandidates).toBe(0);
        expect(model.statusSummary).toEqual([]);
        expect(model.candidates).toEqual([]);
        expect(model.assignedCoordinators).toBe(0);
        expect(model.unassignedCoordinators).toBe(0);
        expect(model.jobOwnerLabel).toBe('Unassigned');
    });

    it('shows overflow warning for large shortlists', () => {
        const candidates = Array.from({ length: SHORTLIST_REPORT_OVERFLOW_THRESHOLD + 1 }, (_, index) =>
            makeCandidate({ id: index + 1 }),
        );
        const model = buildShortlistStatusReportModel({
            job: makeJob(),
            candidates,
            selectionMode: 'all',
        });
        expect(model.showOverflowWarning).toBe(true);
        expect(model.totalCandidates).toBe(SHORTLIST_REPORT_OVERFLOW_THRESHOLD + 1);
    });

    it('maps persisted short_summary onto report rows', () => {
        const row = mapCandidateToReportRow(
            makeCandidate({
                id: 9,
                short_summary: ' Python engineer with 5 years at Acme. ',
            } as Partial<Candidate> & { id: number }),
        );
        expect(row?.shortSummary).toBe('Python engineer with 5 years at Acme.');
    });

    it('maps years of experience onto report rows', () => {
        const row = mapCandidateToReportRow(
            makeCandidate({
                id: 10,
                years_of_experience: 4.5,
                short_summary: 'Engineer. Notable projects include CRM rollout.',
            } as Partial<Candidate> & { id: number }),
        );
        expect(row?.yearsOfExperience).toBe(4.5);
        expect(row?.shortSummary).toContain('CRM rollout');
    });

    it('formats ATS score and fallback fields', () => {
        expect(formatShortlistAtsScore(52)).toBe('52');
        expect(formatShortlistAtsScore(52.4)).toBe('52.4');
        expect(formatShortlistAtsScore(null)).toBe('—');
        expect(mapCandidateToReportRow(makeCandidate({ id: 5, full_name: '', phone: undefined, current_location: undefined }))).toEqual({
            id: 5,
            name: 'Candidate 5',
            email: 'c5@example.com',
            status: 'New',
            coordinator: 'Unassigned',
            atsScore: '—',
            phone: '—',
            location: '—',
            expectedSalary: null,
            coreSkills: [],
            shortSummary: '',
            currentTitle: '',
            currentCompany: '',
            yearsOfExperience: null,
        });
    });

    it('includes Years of ex. in report column options', () => {
        expect(SHORTLIST_REPORT_COLUMNS.some((column) => column.id === 'yearsOfExperience')).toBe(true);
        expect(SHORTLIST_REPORT_COLUMNS.find((column) => column.id === 'yearsOfExperience')?.label).toBe(
            'Years of ex.',
        );
    });

    it('buildShortlistReportCandidateSummaryContent structures role, years, skills, and projects', () => {
        expect(
            buildShortlistReportCandidateSummaryContent({
                id: 1,
                name: 'A',
                email: 'a@example.com',
                status: 'New',
                coordinator: 'Unassigned',
                atsScore: '—',
                phone: '—',
                location: '—',
                expectedSalary: null,
                coreSkills: ['Python', 'Django'],
                shortSummary:
                    'Legacy text. Notable projects include Payments API — Python; Admin portal — Django.',
                currentTitle: 'Backend Engineer',
                currentCompany: 'TechCo',
                yearsOfExperience: 5,
            }),
        ).toEqual({
            roleLabel: 'Current Role',
            currentRole: 'Backend Engineer',
            yearsOfExperience: '5 years',
            skills: ['Python', 'Django'],
            projects: [
                { name: 'Payments API', technologies: 'Python' },
                { name: 'Admin portal', technologies: 'Django' },
            ],
        });
    });

    it('formatShortlistYearsOfExperienceDuration supports zero years', () => {
        expect(formatShortlistYearsOfExperienceDuration(0)).toBe('0 years');
        expect(formatShortlistYearsOfExperienceDuration(null)).toBeNull();
    });

    it('buildShortlistReportCandidateSummaryContent returns null when no display fields exist', () => {
        expect(
            buildShortlistReportCandidateSummaryContent({
                id: 1,
                name: 'A',
                email: 'a@example.com',
                status: 'New',
                coordinator: 'Unassigned',
                atsScore: '—',
                phone: '—',
                location: '—',
                expectedSalary: null,
                coreSkills: [],
                shortSummary: 'Legacy prose only with no notable projects segment.',
                currentTitle: '',
                currentCompany: '',
                yearsOfExperience: null,
            }),
        ).toBeNull();
    });

    it('buildShortlistReportCandidateSummaryContent keeps long skill lists from structured fields', () => {
        const skills = ['Python', 'JavaScript', 'React', 'MySQL', 'MongoDB', 'HTML', 'CSS', 'Tailwind'];
        const content = buildShortlistReportCandidateSummaryContent({
            id: 2,
            name: 'B',
            email: 'b@example.com',
            status: 'New',
            coordinator: 'Unassigned',
            atsScore: '—',
            phone: '—',
            location: '—',
            expectedSalary: null,
            coreSkills: skills,
            shortSummary: '',
            currentTitle: 'Engineer',
            currentCompany: '',
            yearsOfExperience: 0,
        });
        expect(content?.skills).toEqual(skills);
        expect(content?.yearsOfExperience).toBe('0 years');
        expect(content?.roleLabel).toBe('Role');
    });

    it('parseProjectsFromShortSummary returns empty when no project section exists', () => {
        expect(parseProjectsFromShortSummary('Engineer with Python skills.')).toEqual([]);
    });

    it('parseProjectsFromShortSummary supports explicit project fields', () => {
        expect(
            parseProjectsFromShortSummary(
                'Notable projects include Project: ATS Platform | Description: Resume matching workflow | Technologies: Python, Django.',
            ),
        ).toEqual([
            {
                name: 'ATS Platform',
                description: 'Resume matching workflow',
                technologies: 'Python, Django',
            },
        ]);
    });

    it('parseProjectsFromShortSummary supports multiple structured projects with descriptions', () => {
        expect(
            parseProjectsFromShortSummary(
                'Notable projects include Project: Lead Generation CRM | Description: Developed backend APIs for lead and candidate management. | Technologies: Python, Django, PostgreSQL; Project: Email Integration | Description: Implemented Gmail and Outlook synchronization.',
            ),
        ).toEqual([
            {
                name: 'Lead Generation CRM',
                description: 'Developed backend APIs for lead and candidate management.',
                technologies: 'Python, Django, PostgreSQL',
            },
            {
                name: 'Email Integration',
                description: 'Implemented Gmail and Outlook synchronization',
            },
        ]);
    });

    it('resolveShortlistSummaryCurrentRole uses title only to avoid duplicate company text', () => {
        expect(resolveShortlistSummaryCurrentRole('Senior Backend Engineer', 'Acme Corp')).toBe(
            'Senior Backend Engineer',
        );
    });

    it('uses the required default report column visibility', () => {
        expect(SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS).toEqual([
            'name',
            'expectedSalary',
            'coreSkills',
            'coordinator',
            'location',
        ]);
    });

    it('formats missing short summary fallback text', () => {
        expect(formatShortlistCandidateSummaryDisplay('')).toBe(SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE);
        expect(formatShortlistCandidateSummaryDisplay('  ')).toBe(SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE);
        expect(formatShortlistCandidateSummaryDisplay('Experienced engineer.')).toBe('Experienced engineer.');
    });

    it('parses paragraph short summary into sentence bullets', () => {
        expect(
            parseShortSummaryToBullets(
                'Senior Backend Engineer at ABC Company. 7 years of experience. Core skills include Python, Django, PostgreSQL, AWS. Experienced in building scalable backend APIs and data pipelines.',
            ),
        ).toEqual([
            'Senior Backend Engineer at ABC Company',
            '7 years of experience',
            'Core skills include Python, Django, PostgreSQL, AWS',
            'Experienced in building scalable backend APIs and data pipelines',
        ]);
    });

    it('returns null bullets for empty short summary', () => {
        expect(parseShortSummaryToBullets('')).toBeNull();
        expect(parseShortSummaryToBullets('   ')).toBeNull();
        expect(parseShortSummaryToBullets(null)).toBeNull();
    });

    it('parses line-separated and prefixed bullet summaries', () => {
        expect(
            parseShortSummaryToBullets('• Aviation operations\n- Strategic leadership\n* Project management'),
        ).toEqual(['Aviation operations', 'Strategic leadership', 'Project management']);
    });

    it('normalizes whitespace in bullet parsing', () => {
        expect(parseShortSummaryToBullets('  Role summary.   Core skills include Python.  ')).toEqual([
            'Role summary',
            'Core skills include Python',
        ]);
    });

    it('does not split decimal values when parsing sentence bullets', () => {
        expect(parseShortSummaryToBullets('Candidate has 3.5 years of experience with Node.js.')).toEqual([
            'Candidate has 3.5 years of experience with Node.js',
        ]);
    });

    it('preserves long text values in report rows', () => {
        const longName = 'A'.repeat(120);
        const longLocation = 'B'.repeat(120);
        const model = buildShortlistStatusReportModel({
            job: makeJob({
                lead: { id: 1, company_name: 'C'.repeat(120) },
                client_job_designation: 'D'.repeat(120),
            }),
            candidates: [
                makeCandidate({
                    id: 1,
                    full_name: longName,
                    current_location: longLocation,
                    candidate_coordinator: {
                        id: 1,
                        first_name: 'E'.repeat(60),
                        last_name: 'F'.repeat(60),
                        email: 'long@example.com',
                    },
                }),
            ],
            selectionMode: 'all',
        });
        expect(model.companyName).toHaveLength(120);
        expect(model.jobTitle).toHaveLength(120);
        expect(model.candidates[0]?.name).toBe(longName);
        expect(model.candidates[0]?.location).toBe(longLocation);
    });

    it('resolves selected candidates through shared list resolver', async () => {
        const visible = [makeCandidate({ id: 1 }), makeCandidate({ id: 2 })];
        vi.mocked(candidateService.getCandidates).mockResolvedValue({
            results: visible,
            count: 2,
        });

        const listParams = { best_match_job: 42, page: 1, search: 'react' };
        const result = await resolveShortlistReportCandidates({
            selectedIds: new Set([1]),
            visibleCandidates: visible,
            totalCount: 2,
            listParams,
        });

        expect(result.selectionMode).toBe('selected');
        expect(result.candidates).toHaveLength(1);
        expect(result.candidates[0]?.id).toBe(1);
        expect(candidateService.getCandidates).not.toHaveBeenCalled();
    });

    it('fetches all candidates with the same list params when none are selected', async () => {
        vi.mocked(candidateService.getCandidates)
            .mockResolvedValueOnce({ results: [makeCandidate({ id: 1 })], count: 2 })
            .mockResolvedValueOnce({ results: [makeCandidate({ id: 2, status: 'Shortlisted' })], count: 2 });

        const listParams = {
            best_match_job: 42,
            page: 3,
            search: 'dheeraj',
            status: 'new',
            ordering: '-updated_at',
        };
        const result = await resolveShortlistReportCandidates({
            selectedIds: new Set(),
            visibleCandidates: [makeCandidate({ id: 1 })],
            totalCount: 2,
            pageSize: 1,
            listParams,
        });

        expect(result.selectionMode).toBe('all');
        expect(result.candidates).toHaveLength(2);
        expect(candidateService.getCandidates).toHaveBeenNthCalledWith(
            1,
            { ...listParams, page: 1 },
            expect.any(Object),
        );
        expect(candidateService.getCandidates).toHaveBeenNthCalledWith(
            2,
            { ...listParams, page: 2 },
            expect.any(Object),
        );
    });
});
