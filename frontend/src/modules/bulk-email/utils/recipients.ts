import type { Candidate } from '@/modules/candidates/services/candidateService';
import type { Job } from '@/modules/jobs/services/jobsService';
import type {
    BulkEmailJobContext,
    BulkEmailLaunchConfig,
    BulkEmailRecipient,
    BulkEmailRecipientInput,
    BulkEmailSource,
    RecipientStatus,
} from '@/modules/bulk-email/types';
import { resolveRecipientCoordinatorId } from '@/modules/bulk-email/utils/campaignUtils';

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

/** When all selected candidates share one linked job, pass that context to preview/send. */
export function resolveJobContextFromCandidates(candidates: Candidate[]): BulkEmailJobContext | null {
    const jobIds = new Set<number>();
    let context: BulkEmailJobContext | null = null;

    for (const candidate of candidates) {
        const posting = candidate.linked_job_postings?.find((row) => row.job_description_id);
        if (!posting?.job_description_id) continue;
        jobIds.add(posting.job_description_id);
        if (!context) {
            const companyName = posting.company_name?.trim() || candidate.current_company?.trim() || 'Company';
            context = {
                jobId: posting.job_description_id,
                jobTitle:
                    posting.job_title?.trim() ||
                    candidate.job_applied_for ||
                    candidate.designation_applied_for ||
                    candidate.current_title ||
                    'Open Role',
                companyName,
                clientName: companyName,
            };
        }
    }

    return jobIds.size === 1 ? context : null;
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
            candidate_coordinator: row.candidate_coordinator ?? null,
            candidate_coordinator_id: row.candidate_coordinator_id ?? row.candidate_coordinator?.id ?? null,
            expected_joining: row.expected_joining ?? null,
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
            linkedin_url: candidate.linkedin_url ?? candidate.linkedin_profile ?? null,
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
            candidate_coordinator: candidate.candidate_coordinator ?? null,
            candidate_coordinator_id: resolveRecipientCoordinatorId({
                candidate_coordinator: candidate.candidate_coordinator ?? null,
                candidate_coordinator_id: null,
            }),
            expected_joining: candidate.expected_joining ?? candidate.expected_joining_date ?? null,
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
