import type { Candidate } from '@/modules/candidates/services/candidateService';
import type { CandidateListQueryParams } from '@/modules/candidates/services/candidateService';
import {
    DEFAULT_CANDIDATE_LIST_PAGE_SIZE,
    fetchAllCandidatesForList,
    resolveSelectedCandidatesForList,
} from '@/modules/candidates/utils/candidateListResolution';
import { getJobOwnerDisplay, getJobOwnerDisplayFromJob } from '@/modules/jobs/jobOwnerDisplay';
import type { Job } from '@/modules/jobs/services/jobsService';

export const SHORTLIST_REPORT_OVERFLOW_THRESHOLD = 35;

export const SHORTLIST_REPORT_TITLE = 'Short Listed Candidate Status Report';

export const SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE = 'Short summary not available.';

export function formatShortlistCandidateSummaryDisplay(summary: string | null | undefined): string {
    const trimmed = summary?.trim();
    return trimmed ? trimmed : SHORTLIST_CANDIDATE_SUMMARY_UNAVAILABLE;
}

const SUMMARY_BULLET_PREFIX = /^[\s•·\-*–—]+/;

function normalizeSummaryBulletItem(item: string): string {
    return item.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/g, '').trim();
}

function tryParseSummaryJsonBulletArray(text: string): string[] | null {
    if (!text.startsWith('[')) {
        return null;
    }
    try {
        const parsed: unknown = JSON.parse(text);
        if (!Array.isArray(parsed)) {
            return null;
        }
        const items = parsed
            .map((entry) => (typeof entry === 'string' ? entry : String(entry)))
            .map((entry) => normalizeSummaryBulletItem(entry))
            .filter(Boolean);
        return items.length > 0 ? items : null;
    } catch {
        return null;
    }
}

function splitSummaryByExplicitLines(text: string): string[] | null {
    if (!text.includes('\n')) {
        return null;
    }
    const lines = text
        .split(/\n+/)
        .map((line) => line.replace(SUMMARY_BULLET_PREFIX, '').trim())
        .filter(Boolean);
    if (lines.length === 0) {
        return null;
    }
    return lines.map(normalizeSummaryBulletItem).filter(Boolean);
}

function splitSummaryBySentences(text: string): string[] {
    const parts = text
        .split(/(?<!\d)[.!?]\s+(?=[A-Z\d"'(]|Core skills|Currently at)/i)
        .map((part) => part.trim())
        .filter(Boolean);

    if (parts.length === 0) {
        const single = normalizeSummaryBulletItem(text);
        return single ? [single] : [];
    }

    return parts.map(normalizeSummaryBulletItem).filter(Boolean);
}

/**
 * Converts persisted plain-text short_summary into bullet items for report display.
 * Returns null when the summary is empty (caller should show fallback text).
 */
export function parseShortSummaryToBullets(summary: string | null | undefined): string[] | null {
    const trimmed = summary?.trim();
    if (!trimmed) {
        return null;
    }

    const jsonBullets = tryParseSummaryJsonBulletArray(trimmed);
    if (jsonBullets?.length) {
        return jsonBullets;
    }

    const normalized = trimmed.replace(/\r\n/g, '\n');
    const lineBullets = splitSummaryByExplicitLines(normalized);
    if (lineBullets && lineBullets.length > 1) {
        return lineBullets;
    }

    const sentenceBullets = splitSummaryBySentences(normalized.replace(/\n+/g, ' ').trim());
    return sentenceBullets.length > 0 ? sentenceBullets : null;
}

export function formatShortlistYearsOfExperience(value: number | null | undefined): string {
    if (value === null || value === undefined) return '—';
    const numeric = typeof value === 'number' ? value : Number(String(value));
    if (!Number.isFinite(numeric)) return '—';
    return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(1);
}

export type ShortlistReportSelectionMode = 'selected' | 'all';

export type ShortlistStatusSummaryRow = {
    label: string;
    count: number;
};

export type ShortlistCoordinatorBreakdownRow = {
    label: string;
    count: number;
};

export type ShortlistReportKpi = {
    key: string;
    label: string;
    count: number;
};

export type ShortlistReportCandidateRow = {
    id: number;
    name: string;
    email: string;
    status: string;
    coordinator: string;
    atsScore: string;
    phone: string;
    location: string;
    expectedSalary: number | string | null;
    coreSkills: string[];
    shortSummary: string;
    currentTitle: string;
    currentCompany: string;
    yearsOfExperience: number | null;
    /** Candidate notes, newest first. Shown in the summary when the "Notes" summary option is on. */
    notes?: string[];
    /** Saved screening for this job. Shown in the summary when the "Screening" summary option is on. */
    screening?: ShortlistReportScreening | null;
};

export type ShortlistReportScreeningItem = {
    question: string;
    answer: string;
    /** e.g. "4 / 5"; null when the question has no score. */
    score: string | null;
};

export type ShortlistReportScreening = {
    round: string | null;
    /** e.g. "3.5 / 5 (70%)"; null when no total score was recorded. */
    totalScore: string | null;
    items: ShortlistReportScreeningItem[];
};

/** Extra details that can be toggled into the "Candidate Short Summary" section. */
export type ShortlistReportSummaryOptionId = 'notes' | 'screening';

export const SHORTLIST_REPORT_SUMMARY_OPTIONS: { value: ShortlistReportSummaryOptionId; label: string }[] = [
    { value: 'notes', label: 'Notes' },
    { value: 'screening', label: 'Screening' },
];

export const SHORTLIST_REPORT_DEFAULT_SUMMARY_OPTION_IDS: ShortlistReportSummaryOptionId[] = [];

/** Candidate id (stringified) -> extra summary details. */
export type ShortlistReportSummaryExtras = {
    notesById?: ReadonlyMap<string, string[]>;
    screeningById?: ReadonlyMap<string, ShortlistReportScreening>;
};

const NOTABLE_PROJECTS_IN_SUMMARY = /notable projects include\s+(.+)$/i;
const PROJECT_NAME_TECHNOLOGIES = /^(.+?)\s+[—–-]\s+(.+)$/;
const PROJECT_FIELD_SPLIT = /\s*\|\s*/;

export type ShortlistReportSummaryProjectItem = {
    name: string;
    description?: string;
    technologies?: string;
};

export type ShortlistReportCandidateSummaryContent = {
    roleLabel: 'Role' | 'Current Role';
    currentRole: string | null;
    yearsOfExperience: string | null;
    skills: string[];
    projects: ShortlistReportSummaryProjectItem[];
};

export function resolveShortlistSummaryCurrentRole(title: string, company: string): string | null {
    const roleTitle = title.trim();
    const employer = company.trim();
    if (roleTitle) return roleTitle;
    if (employer) return `Currently at ${employer}`;
    return null;
}

export function formatShortlistYearsOfExperienceDuration(years: number | null | undefined): string | null {
    if (years === null || years === undefined || !Number.isFinite(Number(years))) {
        return null;
    }
    const numeric = Number(years);
    const value = formatShortlistYearsOfExperience(numeric);
    if (value === '—') return null;
    const unit = numeric === 1 ? 'year' : 'years';
    return `${value} ${unit}`;
}

export function extractNotableProjectsFromShortSummary(summary: string): string | null {
    const trimmed = summary.trim();
    if (!trimmed) return null;
    const match = trimmed.match(NOTABLE_PROJECTS_IN_SUMMARY);
    return match?.[1]?.trim().replace(/[.\s]+$/g, '') || null;
}

function parseStructuredProjectSegment(segment: string): ShortlistReportSummaryProjectItem | null {
    const parts = segment
        .split(PROJECT_FIELD_SPLIT)
        .map((part) => part.trim())
        .filter(Boolean);

    if (parts.length === 0) return null;

    let name = '';
    let description = '';
    let technologies = '';

    for (const part of parts) {
        const lower = part.toLowerCase();
        if (lower.startsWith('project:')) {
            name = part.slice('project:'.length).trim();
            continue;
        }
        if (lower.startsWith('description:')) {
            description = part.slice('description:'.length).trim();
            continue;
        }
        if (lower.startsWith('technologies:')) {
            technologies = part.slice('technologies:'.length).trim();
            continue;
        }
    }

    if (!name) {
        return null;
    }

    const parsed: ShortlistReportSummaryProjectItem = { name };
    if (description) {
        parsed.description = description;
    }
    if (technologies) {
        parsed.technologies = technologies;
    }
    return parsed;
}

function parseSimpleProjectSegment(segment: string): ShortlistReportSummaryProjectItem {
    const techMatch = segment.match(PROJECT_NAME_TECHNOLOGIES);
    if (techMatch) {
        return {
            name: techMatch[1].trim(),
            technologies: techMatch[2].trim(),
        };
    }

    return { name: segment };
}

/** Parses persisted short_summary project text (semicolon-separated resume lines). */
export function parseProjectsFromShortSummary(summary: string): ShortlistReportSummaryProjectItem[] {
    const raw = extractNotableProjectsFromShortSummary(summary);
    if (!raw) return [];

    return raw
        .split(/\s*;\s*/)
        .map((segment) => segment.trim())
        .filter(Boolean)
        .map((segment) => parseStructuredProjectSegment(segment) ?? parseSimpleProjectSegment(segment));
}

export function buildShortlistReportCandidateSummaryContent(
    row: ShortlistReportCandidateRow,
): ShortlistReportCandidateSummaryContent | null {
    const currentRole = resolveShortlistSummaryCurrentRole(row.currentTitle, row.currentCompany);
    const yearsOfExperience = formatShortlistYearsOfExperienceDuration(row.yearsOfExperience);
    const skills = row.coreSkills;
    const projects = parseProjectsFromShortSummary(row.shortSummary);

    if (!currentRole && !yearsOfExperience && skills.length === 0 && projects.length === 0) {
        return null;
    }

    const yoeNumeric = row.yearsOfExperience;
    const roleLabel: 'Role' | 'Current Role' =
        yoeNumeric != null && Number.isFinite(yoeNumeric) && yoeNumeric > 0 ? 'Current Role' : 'Role';

    return {
        roleLabel,
        currentRole,
        yearsOfExperience,
        skills,
        projects,
    };
}

export type ShortlistReportColumnId =
    | 'name'
    | 'expectedSalary'
    | 'coreSkills'
    | 'yearsOfExperience'
    | 'email'
    | 'status'
    | 'coordinator'
    | 'atsScore'
    | 'phone'
    | 'location';

export type ShortlistReportColumnDefinition = {
    id: ShortlistReportColumnId;
    label: string;
    defaultVisible: boolean;
    className: string;
};

export const SHORTLIST_REPORT_COLUMNS: ShortlistReportColumnDefinition[] = [
    { id: 'name', label: 'Name', defaultVisible: true, className: 'shortlist-report-col-name' },
    {
        id: 'expectedSalary',
        label: 'Expected Salary',
        defaultVisible: true,
        className: 'shortlist-report-col-expected-salary',
    },
    {
        id: 'coreSkills',
        label: 'Core Skills',
        defaultVisible: true,
        className: 'shortlist-report-col-core-skills',
    },
    {
        id: 'yearsOfExperience',
        label: 'Years of ex.',
        defaultVisible: false,
        className: 'shortlist-report-col-years-of-experience',
    },
    { id: 'email', label: 'Email', defaultVisible: false, className: 'shortlist-report-col-email' },
    { id: 'status', label: 'Status', defaultVisible: false, className: 'shortlist-report-col-status' },
    { id: 'coordinator', label: 'Coordinator', defaultVisible: true, className: 'shortlist-report-col-coordinator' },
    { id: 'atsScore', label: 'ATS Score', defaultVisible: false, className: 'shortlist-report-col-ats' },
    { id: 'phone', label: 'Phone Number', defaultVisible: false, className: 'shortlist-report-col-phone' },
    { id: 'location', label: 'Location', defaultVisible: true, className: 'shortlist-report-col-location' },
];

export const SHORTLIST_REPORT_DEFAULT_VISIBLE_COLUMN_IDS: ShortlistReportColumnId[] = SHORTLIST_REPORT_COLUMNS
    .filter((column) => column.defaultVisible)
    .map((column) => column.id);

export const SHORTLIST_REPORT_COLUMN_VISIBILITY_OPTIONS = SHORTLIST_REPORT_COLUMNS.map((column) => ({
    value: column.id,
    label: column.label,
}));

export type ShortlistStatusReportModel = {
    reportTitle: string;
    companyName: string;
    jobTitle: string;
    jobOwnerLabel: string;
    jobOwnerEmail: string | null;
    jobId: number | null;
    generatedAt: string;
    generatedAtLabel: string;
    scopeLabel: string;
    totalCandidates: number;
    statusSummary: ShortlistStatusSummaryRow[];
    kpis: ShortlistReportKpi[];
    coordinatorBreakdown: ShortlistCoordinatorBreakdownRow[];
    assignedCoordinators: number;
    unassignedCoordinators: number;
    candidates: ShortlistReportCandidateRow[];
    showOverflowWarning: boolean;
    selectionMode: ShortlistReportSelectionMode;
    selectedCount: number | null;
};

const STATUS_DISPLAY_ORDER = [
    'New',
    'Contacted',
    'Screening',
    'Shortlisted',
    'Interview L1',
    'Interview L2',
    'Offer',
    'Hired',
    'Rejected',
] as const;

function normalizeStatusLabel(raw: string | null | undefined): string {
    const trimmed = (raw ?? '').trim();
    return trimmed || 'New';
}

function normalizeSkillList(skills: Candidate['skills']): string[] {
    if (!Array.isArray(skills)) return [];
    return skills
        .map((skill) => String(skill ?? '').trim())
        .filter(Boolean);
}

function statusSortIndex(label: string): number {
    const index = STATUS_DISPLAY_ORDER.indexOf(label as (typeof STATUS_DISPLAY_ORDER)[number]);
    return index === -1 ? STATUS_DISPLAY_ORDER.length + 1 : index;
}

export function formatShortlistAtsScore(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    const numeric = typeof value === 'number' ? value : Number(String(value));
    if (!Number.isFinite(numeric)) return '—';
    return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(1);
}

export function formatShortlistCoordinatorLabel(candidate: Candidate): string {
    const owner = getJobOwnerDisplay(candidate.candidate_coordinator ?? null);
    return owner.compactLabel;
}

export function sortStatusSummary(rows: ShortlistStatusSummaryRow[]): ShortlistStatusSummaryRow[] {
    return [...rows].sort((left, right) => {
        const orderDiff = statusSortIndex(left.label) - statusSortIndex(right.label);
        if (orderDiff !== 0) return orderDiff;
        return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
    });
}

export function aggregateStatusSummary(candidates: Candidate[]): ShortlistStatusSummaryRow[] {
    const counts = new Map<string, number>();
    for (const candidate of candidates) {
        const label = normalizeStatusLabel(candidate.status);
        counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return sortStatusSummary([...counts.entries()].map(([label, count]) => ({ label, count })));
}

export function aggregateCoordinatorCounts(candidates: Candidate[]): {
    assignedCoordinators: number;
    unassignedCoordinators: number;
} {
    let assignedCoordinators = 0;
    let unassignedCoordinators = 0;
    for (const candidate of candidates) {
        const owner = getJobOwnerDisplay(candidate.candidate_coordinator ?? null);
        if (owner.isUnassigned) {
            unassignedCoordinators += 1;
        } else {
            assignedCoordinators += 1;
        }
    }
    return { assignedCoordinators, unassignedCoordinators };
}

export function aggregateCoordinatorBreakdown(candidates: Candidate[]): ShortlistCoordinatorBreakdownRow[] {
    const counts = new Map<string, number>();
    for (const candidate of candidates) {
        const label = formatShortlistCoordinatorLabel(candidate);
        counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    return [...counts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((left, right) => {
            const countDiff = right.count - left.count;
            if (countDiff !== 0) return countDiff;
            return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
        });
}

function countStatusTotal(statusSummary: ShortlistStatusSummaryRow[], labels: string[]): number {
    const labelSet = new Set(labels.map((label) => label.toLowerCase()));
    return statusSummary.reduce((total, row) => {
        if (labelSet.has(row.label.toLowerCase())) {
            return total + row.count;
        }
        return total;
    }, 0);
}

export function buildReportKpis(input: {
    totalCandidates: number;
    statusSummary: ShortlistStatusSummaryRow[];
    assignedCoordinators: number;
    unassignedCoordinators: number;
    selectionMode: ShortlistReportSelectionMode;
    selectedCount: number | null;
}): ShortlistReportKpi[] {
    const kpis: ShortlistReportKpi[] = [
        { key: 'total', label: 'Total Candidates', count: input.totalCandidates },
        {
            key: 'shortlisted',
            label: 'Shortlisted',
            count: countStatusTotal(input.statusSummary, ['Shortlisted']),
        },
        {
            key: 'interview',
            label: 'Interview',
            count: countStatusTotal(input.statusSummary, ['Interview L1', 'Interview L2', 'Screening']),
        },
        {
            key: 'rejected',
            label: 'Rejected',
            count: countStatusTotal(input.statusSummary, ['Rejected']),
        },
        {
            key: 'new',
            label: 'New',
            count: countStatusTotal(input.statusSummary, ['New']),
        },
    ];

    if (input.selectionMode === 'selected' && typeof input.selectedCount === 'number') {
        kpis.push({ key: 'selected', label: 'Selected', count: input.selectedCount });
    }

    kpis.push(
        { key: 'assigned', label: 'Assigned Coordinators', count: input.assignedCoordinators },
        { key: 'unassigned', label: 'Unassigned Coordinators', count: input.unassignedCoordinators },
    );

    return kpis;
}

function buildScopeLabel(selectionMode: ShortlistReportSelectionMode, selectedCount: number | null): string {
    if (selectionMode === 'selected' && typeof selectedCount === 'number') {
        return `${selectedCount} selected candidate${selectedCount === 1 ? '' : 's'}`;
    }
    return 'All shortlisted candidates';
}

export function mapCandidateToReportRow(
    candidate: Candidate,
    extras: ShortlistReportSummaryExtras = {},
): ShortlistReportCandidateRow | null {
    if (typeof candidate.id !== 'number') return null;
    return {
        id: candidate.id,
        name: candidate.full_name?.trim() || `Candidate ${candidate.id}`,
        email: candidate.primary_email?.trim() || '—',
        status: normalizeStatusLabel(candidate.status),
        coordinator: formatShortlistCoordinatorLabel(candidate),
        atsScore: formatShortlistAtsScore(candidate.job_ats_score),
        phone: candidate.phone?.trim() || '—',
        location: candidate.current_location?.trim() || '—',
        expectedSalary: candidate.expected_salary ?? candidate.expected_ctc ?? null,
        coreSkills: normalizeSkillList(candidate.skills),
        shortSummary: candidate.short_summary?.trim() ?? '',
        currentTitle: candidate.current_title?.trim() ?? '',
        currentCompany: candidate.current_company?.trim() ?? '',
        yearsOfExperience: (() => {
            const raw = candidate.years_of_experience;
            if (raw == null) return null;
            const numeric = Number(raw);
            return Number.isFinite(numeric) ? numeric : null;
        })(),
        ...(extras.notesById ? { notes: extras.notesById.get(String(candidate.id)) ?? [] } : {}),
        ...(extras.screeningById ? { screening: extras.screeningById.get(String(candidate.id)) ?? null } : {}),
    };
}

type ReportAggregation = {
    reportRows: ShortlistReportCandidateRow[];
    statusSummary: ShortlistStatusSummaryRow[];
    coordinatorBreakdown: ShortlistCoordinatorBreakdownRow[];
    assignedCoordinators: number;
    unassignedCoordinators: number;
};

function aggregateReportData(candidates: Candidate[], extras: ShortlistReportSummaryExtras): ReportAggregation {
    const statusCounts = new Map<string, number>();
    const coordinatorCounts = new Map<string, number>();
    const reportRows: ShortlistReportCandidateRow[] = [];
    let assignedCoordinators = 0;
    let unassignedCoordinators = 0;

    for (const candidate of candidates) {
        const row = mapCandidateToReportRow(candidate, extras);
        if (!row) continue;

        reportRows.push(row);

        const statusLabel = row.status;
        statusCounts.set(statusLabel, (statusCounts.get(statusLabel) ?? 0) + 1);

        const coordinatorLabel = row.coordinator;
        coordinatorCounts.set(coordinatorLabel, (coordinatorCounts.get(coordinatorLabel) ?? 0) + 1);

        const owner = getJobOwnerDisplay(candidate.candidate_coordinator ?? null);
        if (owner.isUnassigned) {
            unassignedCoordinators += 1;
        } else {
            assignedCoordinators += 1;
        }
    }

    const coordinatorBreakdown = [...coordinatorCounts.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((left, right) => {
            const countDiff = right.count - left.count;
            if (countDiff !== 0) return countDiff;
            return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
        });

    return {
        reportRows,
        statusSummary: sortStatusSummary(
            [...statusCounts.entries()].map(([label, count]) => ({ label, count })),
        ),
        coordinatorBreakdown,
        assignedCoordinators,
        unassignedCoordinators,
    };
}

export function buildShortlistStatusReportModel(input: {
    job: Job;
    candidates: Candidate[];
    selectionMode: ShortlistReportSelectionMode;
    selectedCount?: number | null;
    generatedAt?: Date;
    extras?: ShortlistReportSummaryExtras;
}): ShortlistStatusReportModel {
    const generatedAt = input.generatedAt ?? new Date();
    const jobOwner = getJobOwnerDisplayFromJob(input.job);
    const companyName = input.job.lead?.company_name?.trim() || 'Company';
    const jobTitle = (input.job.client_job_designation ?? input.job.industry_designation ?? 'Open Role')
        .replace(/,\s*$/, '')
        .trim();
    const { reportRows, statusSummary, coordinatorBreakdown, assignedCoordinators, unassignedCoordinators } =
        aggregateReportData(input.candidates, input.extras ?? {});
    const selectedCount =
        input.selectionMode === 'selected' && typeof input.selectedCount === 'number'
            ? input.selectedCount
            : null;

    return {
        reportTitle: SHORTLIST_REPORT_TITLE,
        companyName,
        jobTitle,
        jobOwnerLabel: jobOwner.compactLabel,
        jobOwnerEmail: jobOwner.email,
        jobId: typeof input.job.id === 'number' ? input.job.id : null,
        generatedAt: generatedAt.toISOString(),
        generatedAtLabel: generatedAt.toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
        }),
        scopeLabel: buildScopeLabel(input.selectionMode, selectedCount),
        totalCandidates: reportRows.length,
        statusSummary,
        kpis: buildReportKpis({
            totalCandidates: reportRows.length,
            statusSummary,
            assignedCoordinators,
            unassignedCoordinators,
            selectionMode: input.selectionMode,
            selectedCount,
        }),
        coordinatorBreakdown,
        assignedCoordinators,
        unassignedCoordinators,
        candidates: reportRows,
        showOverflowWarning: reportRows.length > SHORTLIST_REPORT_OVERFLOW_THRESHOLD,
        selectionMode: input.selectionMode,
        selectedCount,
    };
}

export async function resolveShortlistReportCandidates(input: {
    selectedIds: Set<number>;
    visibleCandidates: Candidate[];
    totalCount: number;
    listParams: CandidateListQueryParams;
    pageSize?: number;
    signal?: AbortSignal;
}): Promise<{ candidates: Candidate[]; selectionMode: ShortlistReportSelectionMode }> {
    const options = {
        pageSize: input.pageSize ?? DEFAULT_CANDIDATE_LIST_PAGE_SIZE,
        signal: input.signal,
    };

    if (input.selectedIds.size > 0) {
        const candidates = await resolveSelectedCandidatesForList(
            input.selectedIds,
            input.visibleCandidates,
            input.totalCount,
            input.listParams,
            options,
        );
        return { candidates, selectionMode: 'selected' };
    }

    const candidates = await fetchAllCandidatesForList(input.totalCount, input.listParams, options);
    return { candidates, selectionMode: 'all' };
}
