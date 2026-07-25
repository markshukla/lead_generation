import { toDateInputValue } from '@/modules/candidates/candidateFormUtils';
import {
    CANDIDATE_INLINE_SOURCE_LABELS,
    CANDIDATE_INLINE_SOURCE_OPTIONS,
} from '@/modules/candidates/inlineEdit/candidateInlineEdit';
import type {
    BenchPoolCandidate,
    BenchPoolWritablePayload,
} from '@/modules/benchpool/services/benchpoolService';

export { CANDIDATE_INLINE_SOURCE_LABELS as BENCHPOOL_INLINE_SOURCE_LABELS };
export { CANDIDATE_INLINE_SOURCE_OPTIONS as BENCHPOOL_INLINE_SOURCE_OPTIONS };

export type InlineBenchPoolDraft = {
    full_name: string;
    primary_email: string;
    phone: string;
    current_title: string;
    current_company: string;
    current_designation: string;
    industry_designation: string;
    current_location: string;
    preferred_location: string;
    source: string;
    years_of_experience: string;
    notice_period: string;
    current_ctc: string;
    expected_ctc: string;
    expected_joining: string;
};

export type BenchPoolInlineEditableField =
    | 'full_name'
    | 'primary_email'
    | 'phone'
    | 'current_title'
    | 'current_company'
    | 'current_designation'
    | 'industry_designation'
    | 'current_location'
    | 'preferred_location'
    | 'source'
    | 'years_of_experience'
    | 'notice_period'
    | 'current_ctc'
    | 'expected_ctc'
    | 'expected_joining';

export function buildBenchPoolInlineDraft(candidate: BenchPoolCandidate): InlineBenchPoolDraft {
    return {
        full_name: candidate.full_name || '',
        primary_email: candidate.primary_email || '',
        phone: candidate.phone || '',
        current_title: candidate.current_title || '',
        current_company: candidate.current_company || '',
        current_designation: candidate.current_designation || '',
        industry_designation: candidate.industry_designation || '',
        current_location: candidate.current_location || '',
        preferred_location: candidate.preferred_location || '',
        source: candidate.source || 'manual',
        years_of_experience:
            candidate.years_of_experience != null && candidate.years_of_experience !== undefined
                ? String(candidate.years_of_experience)
                : '',
        notice_period: candidate.notice_period || '',
        current_ctc:
            candidate.current_ctc != null && candidate.current_ctc !== undefined
                ? String(candidate.current_ctc)
                : '',
        expected_ctc:
            candidate.expected_ctc != null && candidate.expected_ctc !== undefined
                ? String(candidate.expected_ctc)
                : '',
        expected_joining: toDateInputValue(candidate.expected_joining ?? undefined),
    };
}

export function buildBenchPoolInlinePayload(
    field: BenchPoolInlineEditableField,
    draft: InlineBenchPoolDraft,
): Partial<BenchPoolWritablePayload> {
    const payload: Partial<BenchPoolWritablePayload> = {};
    switch (field) {
        case 'full_name':
            payload.full_name = draft.full_name.trim();
            break;
        case 'primary_email':
            payload.primary_email = draft.primary_email.trim();
            break;
        case 'phone':
            payload.phone = draft.phone.trim();
            break;
        case 'current_title':
            payload.current_title = draft.current_title.trim();
            break;
        case 'current_company':
            payload.current_company = draft.current_company.trim();
            break;
        case 'current_designation':
            payload.current_designation = draft.current_designation.trim();
            break;
        case 'industry_designation':
            payload.industry_designation = draft.industry_designation.trim();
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
        case 'notice_period':
            payload.notice_period = draft.notice_period.trim();
            break;
        case 'current_ctc':
            payload.current_ctc = draft.current_ctc.trim() ? Number(draft.current_ctc) : undefined;
            break;
        case 'expected_ctc':
            payload.expected_ctc = draft.expected_ctc.trim() ? Number(draft.expected_ctc) : undefined;
            break;
        case 'expected_joining':
            payload.expected_joining = draft.expected_joining.trim()
                ? draft.expected_joining.trim().slice(0, 10)
                : null;
            break;
    }
    return payload;
}
