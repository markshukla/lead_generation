import type { Candidate } from '@/modules/candidates/services/candidateService';
import { candidateService } from '@/modules/candidates/services/candidateService';
import type { Job } from '@/modules/jobs/services/jobsService';
import type {
    BulkEmailJobContext,
    BulkEmailLaunchConfig,
    BulkEmailRecipient,
    BulkEmailRecipientInput,
    BulkEmailSource,
    RecipientStatus,
} from '@/modules/bulk-email/types';

function deriveStatus(email: string | null, seenEmails: Set<string>): RecipientStatus {
    if (!email) return 'missing_email';
    if (!email.includes('@') || email.endsWith('.invalid')) return 'invalid_email';
    const key = email.toLowerCase();
    if (seenEmails.has(key)) return 'duplicate';
    seenEmails.add(key);
    return 'ready';
}

export function buildJobContextFromJob(job: Job): BulkEmailJobContext {
    const companyName = job.lead?.company_name?.trim() || 'Company';
    const jobTitle = (job.client_job_designation ?? job.industry_designation ?? 'Open Role')
        .replace(/,\s*$/, '')
        .trim();
    return {
        jobId: job.id,
        jobTitle,
        companyName,
        clientName: companyName,
        jobLocation: job.job_location?.trim(),
    };
}

export function recipientsFromInputs(
    inputs: BulkEmailRecipientInput[],
    jobContext?: BulkEmailJobContext | null,
): BulkEmailRecipient[] {
    const seen = new Set<string>();
    const defaultJobTitle = jobContext?.jobTitle?.trim() || 'Open Role';
    const defaultCompany = jobContext?.companyName?.trim() || 'Company';

    return inputs.map((row) => {
        const email = row.primary_email?.trim() || null;
        const status = deriveStatus(email, seen);
        const candidateStatus = row.candidate_status?.trim() || 'New';

        return {
            id: row.id,
            full_name: row.full_name?.trim() || `Candidate ${row.id}`,
            job_title: row.job_title?.trim() || defaultJobTitle,
            company_name: row.company_name?.trim() || defaultCompany,
            email,
            phone: row.phone?.trim() || null,
            candidate_status: candidateStatus,
            status,
            resume_attached: Boolean(row.resume),
            email_valid: status === 'ready' || status === 'duplicate',
            shortlisted: row.shortlisted ?? true,
            selected: status === 'ready' || status === 'duplicate',
        };
    });
}

export function recipientInputsFromCandidates(
    candidates: Candidate[],
    jobContext?: BulkEmailJobContext | null,
): BulkEmailRecipientInput[] {
    return candidates
        .filter((candidate) => typeof candidate.id === 'number')
        .map((candidate) => ({
            id: candidate.id as number,
            full_name: candidate.full_name,
            primary_email: candidate.primary_email ?? null,
            phone: candidate.phone ?? null,
            job_title:
                jobContext?.jobTitle ||
                candidate.job_applied_for ||
                candidate.designation_applied_for ||
                candidate.current_title ||
                undefined,
            company_name: jobContext?.companyName || candidate.current_company,
            candidate_status: candidate.status,
            resume: candidate.resume ?? null,
            shortlisted: jobContext ? true : (candidate.status || '').toLowerCase() === 'shortlisted',
        }));
}

export function createLaunchConfig(
    inputs: BulkEmailRecipientInput[],
    source: BulkEmailSource,
    jobContext?: BulkEmailJobContext | null,
): BulkEmailLaunchConfig {
    const recipients = recipientsFromInputs(inputs, jobContext);
    const sessionKey = `${source}-${jobContext?.jobId ?? 'none'}-${recipients.map((r) => r.id).join(',')}`;
    return {
        recipients,
        jobContext: jobContext ?? null,
        source,
        sessionKey,
    };
}

type ParseListResult = { rows: Candidate[]; count: number };

function parseCandidateListResponse(res: unknown): ParseListResult {
    if (Array.isArray(res)) {
        return { rows: res, count: res.length };
    }
    if (res && typeof res === 'object' && 'results' in res && Array.isArray((res as { results: unknown }).results)) {
        const paginated = res as { count?: number; results: Candidate[] };
        return { rows: paginated.results, count: paginated.count ?? paginated.results.length };
    }
    return { rows: [], count: 0 };
}

export async function resolveSelectedCandidatesForJob(
    jobId: number,
    selectedIds: Set<number>,
    visibleCandidates: Candidate[],
    totalCount: number,
    ordering?: string,
    pageSize = 10,
): Promise<Candidate[]> {
    const selected = new Map<number, Candidate>();

    for (const candidate of visibleCandidates) {
        if (typeof candidate.id !== 'number' || !selectedIds.has(candidate.id)) continue;
        selected.set(candidate.id, candidate);
    }

    if (selected.size >= selectedIds.size) {
        return [...selectedIds]
            .map((id) => selected.get(id))
            .filter((candidate): candidate is Candidate => candidate != null);
    }

    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    for (let page = 1; page <= totalPages; page += 1) {
        const res = await candidateService.getCandidates({
            best_match_job: jobId,
            page,
            ordering,
        });
        const { rows } = parseCandidateListResponse(res);
        for (const candidate of rows) {
            if (typeof candidate.id === 'number' && selectedIds.has(candidate.id)) {
                selected.set(candidate.id, candidate);
            }
        }
        if (selected.size >= selectedIds.size) break;
    }

    return [...selectedIds]
        .map((id) => selected.get(id))
        .filter((candidate): candidate is Candidate => candidate != null);
}
