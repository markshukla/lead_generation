import { toDateInputValue } from '@/modules/candidates/candidateFormUtils';
import type { Candidate, CreateCandidatePayload } from '@/modules/candidates/services/candidateService';

export type InlineCandidateDraft = {
    full_name: string;
    primary_email: string;
    designation_applied_for: string;
    industry_designation: string;
    phone: string;
    current_title: string;
    current_designation: string;
    current_company: string;
    current_location: string;
    preferred_location: string;
    source: string;
    years_of_experience: string;
    expected_joining: string;
    expected_ctc: string;
    current_ctc: string;
    notice_period: string;
};

export type InlineEditableField =
    | 'full_name'
    | 'primary_email'
    | 'designation_applied_for'
    | 'industry_designation'
    | 'phone'
    | 'current_title'
    | 'current_designation'
    | 'current_company'
    | 'current_location'
    | 'preferred_location'
    | 'source'
    | 'years_of_experience'
    | 'expected_joining'
    | 'expected_ctc'
    | 'current_ctc'
    | 'notice_period';

/** Keep in sync with Add Candidate `SOURCE_OPTIONS`. */
export const CANDIDATE_INLINE_SOURCE_OPTIONS = [
    { value: 'manual', label: 'Manual Entry' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'email', label: 'Email' },
    { value: 'referral', label: 'Referral' },
    { value: 'job_portal', label: 'Job Portal' },
    { value: 'website', label: 'Company Website' },
    { value: 'other', label: 'Other' },
] as const;

export const CANDIDATE_INLINE_SOURCE_LABELS: Record<string, string> = {
    manual: 'Manual',
    linkedin: 'LinkedIn',
    email: 'Email',
    referral: 'Referral',
    job_portal: 'Job Portal',
    website: 'Website',
    other: 'Other',
};

export function buildInlineCandidateDraft(candidate: Candidate): InlineCandidateDraft {
    return {
        full_name: candidate.full_name || '',
        primary_email: candidate.primary_email || '',
        designation_applied_for: candidate.designation_applied_for || candidate.job_applied_for || '',
        industry_designation: candidate.industry_designation || '',
        phone: candidate.phone || '',
        current_title: candidate.current_title || '',
        current_designation: candidate.current_designation || '',
        current_company: candidate.current_company || '',
        current_location: candidate.current_location || '',
        preferred_location: candidate.preferred_location || '',
        source: candidate.source || 'manual',
        years_of_experience:
            candidate.years_of_experience != null && candidate.years_of_experience !== undefined
                ? String(candidate.years_of_experience)
                : '',
        expected_joining: toDateInputValue(candidate.expected_joining ?? undefined),
        expected_ctc:
            candidate.expected_ctc != null && candidate.expected_ctc !== undefined
                ? String(candidate.expected_ctc)
                : '',
        current_ctc:
            candidate.current_ctc != null && candidate.current_ctc !== undefined
                ? String(candidate.current_ctc)
                : '',
        notice_period: candidate.notice_period || '',
    };
}

export function buildCandidateInlinePayload(
    field: InlineEditableField,
    draft: InlineCandidateDraft,
): Partial<CreateCandidatePayload> {
    const payload: Partial<CreateCandidatePayload> = {};
    switch (field) {
        case 'full_name':
            payload.full_name = draft.full_name.trim();
            break;
        case 'primary_email':
            payload.primary_email = draft.primary_email.trim();
            break;
        case 'designation_applied_for':
            payload.designation_applied_for = draft.designation_applied_for.trim();
            break;
        case 'industry_designation':
            payload.industry_designation = draft.industry_designation.trim();
            break;
        case 'phone':
            payload.phone = draft.phone.trim();
            break;
        case 'current_title':
            payload.current_title = draft.current_title.trim();
            break;
        case 'current_designation':
            payload.current_designation = draft.current_designation.trim();
            break;
        case 'current_company':
            payload.current_company = draft.current_company.trim();
            break;
        case 'current_location':
            payload.current_location = draft.current_location.trim();
            break;
        case 'preferred_location':
            payload.preferred_location = draft.preferred_location.trim();
            break;
        case 'source':
            payload.source = draft.source;
            break;
        case 'years_of_experience':
            payload.years_of_experience = draft.years_of_experience.trim()
                ? Number(draft.years_of_experience)
                : undefined;
            break;
        case 'expected_joining':
            payload.expected_joining = draft.expected_joining.trim()
                ? draft.expected_joining.trim().slice(0, 10)
                : null;
            break;
        case 'expected_ctc':
            payload.expected_ctc = draft.expected_ctc.trim() ? Number(draft.expected_ctc) : undefined;
            break;
        case 'current_ctc':
            payload.current_ctc = draft.current_ctc.trim() ? Number(draft.current_ctc) : undefined;
            break;
        case 'notice_period':
            payload.notice_period = draft.notice_period.trim();
            break;
    }
    return payload;
}
