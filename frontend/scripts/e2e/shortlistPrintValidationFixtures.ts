import { SHORTLIST_REPORT_TITLE, type ShortlistStatusReportModel } from '@/modules/jobs/utils/shortlistReport';

const TADA_NAMES = [
    'Venky Avvaru',
    'Saikat Biswas',
    'Rahul Sharma',
    'Priya Menon',
    'Arjun Nair',
    'Deepika Rao',
    'Mohammed Farhan',
    'Sneha Patel',
    'Karthik Subramanian',
    'Ananya Iyer',
    'Vikram Singh',
    'Meera Krishnan',
    'Rohit Desai',
    'Lakshmi Venkatesh',
    'Amit Chowdhury',
    'Divya Reddy',
    'Sanjay Gupta',
    'Pooja Malhotra',
    'Harish Babu',
    'Neha Kapoor',
    'Suresh Kumar',
    'Tanvi Joshi',
];

function buildCandidates(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        name: TADA_NAMES[index] ?? `Candidate ${index + 1} With Extended Name For Wrapping`,
        status: ['new', 'contacted', 'screening', 'shortlisted'][index % 4]!,
        coordinator: index % 2 === 0 ? 'Coordinator A With Long Name' : 'Coordinator B With Long Name',
        atsScore: `${75 + (index % 20)}`,
        phone: `+91 98765${String(index).padStart(5, '0')}`,
        location: index % 4 === 0 ? 'Hyderabad, Telangana, India' : 'Bengaluru, Karnataka, India',
    }));
}

function buildBaseModel(candidateCount: number): ShortlistStatusReportModel {
    return {
        reportTitle: SHORTLIST_REPORT_TITLE,
        companyName: 'TADA',
        jobTitle: 'Senior Software Engineer',
        jobOwnerLabel: 'Job Owner',
        jobOwnerEmail: 'owner@tada.example.com',
        jobId: 42,
        generatedAt: '2026-07-20T06:30:00.000Z',
        generatedAtLabel: '20/07/2026, 12:00',
        scopeLabel: 'All shortlisted candidates',
        totalCandidates: candidateCount,
        statusSummary: [
            { label: 'New', count: 8 },
            { label: 'Contacted', count: 6 },
            { label: 'Screening', count: 5 },
            { label: 'Shortlisted', count: 3 },
        ],
        kpis: [
            { key: 'new', label: 'New', count: 8 },
            { key: 'contacted', label: 'Contacted', count: 6 },
            { key: 'screening', label: 'Screening', count: 5 },
            { key: 'shortlisted', label: 'Shortlisted', count: 3 },
            { key: 'interview-l1', label: 'Interview L1', count: 2 },
            { key: 'interview-l2', label: 'Interview L2', count: 2 },
            { key: 'offer', label: 'Offer', count: 1 },
            { key: 'hired', label: 'Hired', count: 1 },
            { key: 'rejected', label: 'Rejected', count: 4 },
            { key: 'on-hold', label: 'On Hold', count: 2 },
            { key: 'withdrawn', label: 'Withdrawn', count: 1 },
        ],
        coordinatorBreakdown: [
            { label: 'Coordinator A With Long Name', count: Math.ceil(candidateCount / 2) },
            { label: 'Coordinator B With Long Name', count: Math.floor(candidateCount / 2) },
        ],
        assignedCoordinators: 2,
        unassignedCoordinators: 0,
        candidates: buildCandidates(candidateCount),
        showOverflowWarning: false,
        selectionMode: 'all',
        selectedCount: null,
    };
}

export function createTada22CandidateModel(): ShortlistStatusReportModel {
    return buildBaseModel(22);
}

export function createShortlistPrintValidationModel(candidateCount: number): ShortlistStatusReportModel {
    return buildBaseModel(candidateCount);
}

export const SHORTLIST_PRINT_E2E_DATASETS = [22, 50, 100, 500] as const;

/** Three candidates where the middle row uses extreme wrapping content. */
export function createGiantWrappedRowModel(): ShortlistStatusReportModel {
    const base = buildBaseModel(3);
    return {
        ...base,
        totalCandidates: 3,
        candidates: [
            {
                id: 1,
                name: 'Venky Avvaru',
                status: 'new',
                coordinator: 'Coordinator A With Long Name',
                atsScore: '88',
                phone: '+91 9876500001',
                location: 'Hyderabad, Telangana, India',
            },
            {
                id: 2,
                name: `Dr. ${'Extremely Long Wrapped Candidate Name '.repeat(12)}Smith`,
                status: 'contacted',
                coordinator: 'Coordinator B With Long Name',
                atsScore: '91',
                phone: '+91 9876500002',
                location: 'Bengaluru, Karnataka, India',
            },
            {
                id: 3,
                name: 'Tanvi Joshi',
                status: 'screening',
                coordinator: 'Coordinator A With Long Name',
                atsScore: '76',
                phone: '+91 9876500003',
                location: 'Pune, Maharashtra, India',
            },
        ],
    };
}
