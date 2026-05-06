import type { CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import type { ResumeAutofillResult } from '@/modules/candidates/services/candidateService';
import { buildCandidateForm } from '@/modules/candidates/candidateFormUtils';

const RESUME_AUTOFILL_SCALAR_KEYS: (keyof CreateCandidatePayload)[] = [
    'full_name',
    'primary_email',
    'phone',
    'current_location',
    'preferred_location',
    'current_title',
    'current_company',
    'current_designation',
    'designation_applied_for',
    'industry_designation',
    'years_of_experience',
    'current_ctc',
    'expected_ctc',
    'notice_period',
    'expected_joining',
    'linkedin_url',
    'github_url',
    'portfolio_url',
];

const RESUME_AUTOFILL_ARRAY_KEYS: ('secondary_emails' | 'skills' | 'tags')[] = [
    'secondary_emails',
    'skills',
    'tags',
];

function isBlankAutofillValue(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return false;
}

function normalizeAutofillArray(values: unknown): string[] {
    if (!Array.isArray(values)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of values) {
        const item = String(raw).trim();
        if (!item) continue;
        const normalized = item.toLowerCase();
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        out.push(item);
    }
    return out;
}

/**
 * Apply first-pass resume autofill (same idea as AddCandidateModal) onto a fresh form.
 */
export function mergeAutofillResultIntoForm(result: ResumeAutofillResult | null, parseError: string | null): CreateCandidatePayload {
    const next: CreateCandidatePayload = { ...buildCandidateForm() };
    if (parseError || !result) return next;
    const prev = { ...buildCandidateForm() };

    for (const key of RESUME_AUTOFILL_SCALAR_KEYS) {
        const incoming = result.fields[key];
        if (!isBlankAutofillValue(incoming) && isBlankAutofillValue(prev[key])) {
            (next as unknown as Record<string, unknown>)[key] = incoming;
        }
    }

    for (const key of RESUME_AUTOFILL_ARRAY_KEYS) {
        const incoming = normalizeAutofillArray(result.fields[key]);
        if (incoming.length > 0) {
            (next as unknown as Record<string, unknown>)[key] = incoming;
        }
    }

    if (next.primary_email && next.secondary_emails?.length) {
        const primary = next.primary_email.trim().toLowerCase();
        next.secondary_emails = next.secondary_emails
            .map((email) => email.trim().toLowerCase())
            .filter((email, index, arr) => email !== primary && arr.indexOf(email) === index);
    }
    return next;
}
