import type { Candidate, CreateCandidatePayload } from '@/modules/candidates/services/candidateService';

export function toDateInputValue(raw: string | null | undefined): string {
    if (raw == null || raw === '') return '';
    return String(raw).slice(0, 10);
}

export function buildCandidateForm(source?: Partial<Candidate>): CreateCandidatePayload {
    return {
        full_name: source?.full_name || '',
        primary_email: source?.primary_email || '',
        secondary_emails: [...(source?.secondary_emails || [])],
        phone: source?.phone || '',
        current_location: source?.current_location || '',
        preferred_location: source?.preferred_location || '',
        current_title: source?.current_title || '',
        current_company: source?.current_company || '',
        current_designation: source?.current_designation || '',
        designation_applied_for: source?.designation_applied_for || source?.job_applied_for || '',
        industry_designation: source?.industry_designation || '',
        years_of_experience: source?.years_of_experience ?? undefined,
        current_ctc: source?.current_ctc ?? undefined,
        expected_ctc: source?.expected_ctc ?? undefined,
        notice_period: source?.notice_period || '',
        expected_joining: toDateInputValue(source?.expected_joining ?? undefined) || undefined,
        linkedin_url: source?.linkedin_url || source?.linkedin_profile || '',
        github_url: source?.github_url || '',
        portfolio_url: source?.portfolio_url || '',
        status: source?.status || 'new',
        source: source?.source || 'manual',
        skills: [...(source?.skills || [])],
        tags: [...(source?.tags || [])],
    };
}
