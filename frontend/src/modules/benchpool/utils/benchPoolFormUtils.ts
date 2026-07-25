import type { AddCandidateFormValues } from '@/modules/candidates/components/AddCandidate/addCandidateFormTypes';
import type { BenchPoolWritablePayload } from '@/modules/benchpool/services/benchpoolService';

export function additionalInformationToText(data?: Record<string, unknown> | null): string {
    if (!data || Object.keys(data).length === 0) return '';
    const remarks = data.remarks;
    if (typeof remarks === 'string') return remarks;
    const entries = Object.entries(data).filter(([, value]) => value !== null && value !== undefined && value !== '');
    if (entries.length === 1 && typeof entries[0][1] === 'string') return entries[0][1];
    return JSON.stringify(data, null, 2);
}

export function textToAdditionalInformation(text: string): Record<string, unknown> {
    const trimmed = text.trim();
    if (!trimmed) return {};

    if (trimmed.startsWith('{')) {
        try {
            const parsed: unknown = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed as Record<string, unknown>;
            }
        } catch {
            // Fall back to plain-text remarks.
        }
    }

    return { remarks: trimmed };
}

export function benchPoolPayloadFromForm(
    form: AddCandidateFormValues,
    additionalInformationText?: string,
): BenchPoolWritablePayload {
    const payload: BenchPoolWritablePayload = {
        full_name: form.full_name.trim(),
        primary_email: form.primary_email.trim(),
        phone: form.phone?.trim() || undefined,
        secondary_emails: form.secondary_emails?.length ? [...form.secondary_emails] : undefined,
        current_location: form.current_location?.trim() || undefined,
        preferred_location: form.preferred_location?.trim() || undefined,
        current_title: form.current_title?.trim() || undefined,
        current_company: form.current_company?.trim() || undefined,
        current_designation: form.current_designation?.trim() || undefined,
        designation_applied_for: form.designation_applied_for?.trim() || undefined,
        industry_designation: form.industry_designation?.trim() || undefined,
        linkedin_url: form.linkedin_url?.trim() || undefined,
        github_url: form.github_url?.trim() || undefined,
        portfolio_url: form.portfolio_url?.trim() || undefined,
        status: form.status,
        source: form.source,
        skills: form.skills?.length ? [...form.skills] : undefined,
        tags: form.tags?.length ? [...form.tags] : undefined,
        notice_period: form.notice_period?.trim() || undefined,
        expected_joining:
            form.expected_joining === undefined
                ? undefined
                : form.expected_joining === '' || form.expected_joining === null
                  ? null
                  : String(form.expected_joining).slice(0, 10),
    };

    if (form.years_of_experience != null && !Number.isNaN(form.years_of_experience)) {
        payload.years_of_experience = form.years_of_experience;
    }
    if (form.current_ctc != null && !Number.isNaN(form.current_ctc)) {
        payload.current_ctc = form.current_ctc;
    }
    if (form.expected_ctc != null && !Number.isNaN(form.expected_ctc)) {
        payload.expected_ctc = form.expected_ctc;
    }

    if (additionalInformationText !== undefined) {
        payload.additional_information = textToAdditionalInformation(additionalInformationText);
    }

    return payload;
}
