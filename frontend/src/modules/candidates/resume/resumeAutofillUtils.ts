import type { CreateCandidatePayload, ResumeAutofillResult } from '@/modules/candidates/services/candidateService';
import { buildCandidateForm } from '@/modules/candidates/candidateFormUtils';

export const RESUME_AUTOFILL_SCALAR_KEYS: (keyof CreateCandidatePayload)[] = [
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

export const RESUME_AUTOFILL_ARRAY_KEYS: ('secondary_emails' | 'skills' | 'tags')[] = [
    'secondary_emails',
    'skills',
    'tags',
];

export type ResumeAutofillFieldKey = keyof CreateCandidatePayload;

export type ResumeAutofillContext = {
    autofillBaseForm: CreateCandidatePayload;
    previousAutofill: Partial<CreateCandidatePayload>;
    userEditedFields: Set<ResumeAutofillFieldKey>;
};

const RESUME_WARNING_AI_ASSISTANCE_USED = 'AI assistance was used to complete missing fields.';
const RESUME_WARNING_AI_UNAVAILABLE_PREFIX = 'AI assistance was attempted but returned no result';
const SHOW_AI_ASSISTANCE_BANNER_LINE = process.env.NEXT_PUBLIC_SHOW_RESUME_AI_ASSISTANCE_BANNER === 'true';

/** Shown when resume autofill Gemini fallback hits quota / HTTP 429 (structured diagnostics only). */
export const GEMINI_API_LIMIT_EXCEEDED_MESSAGE =
    'Gemini API limit exceeded. Please enter candidate details manually and continue.';

function isGeminiQuotaOrRateLimitError(diagnostics?: ResumeAutofillResult['diagnostics']): boolean {
    const err = diagnostics?.llm?.error;
    if (!err) return false;

    const code = (err.code || '').toUpperCase();
    if (code === 'QUOTA_EXCEEDED' || code === 'RESOURCE_EXHAUSTED') return true;

    const title = (err.title || '').toLowerCase();
    if (title.includes('quota exceeded')) return true;

    const message = (err.message || '').toLowerCase();
    if (message.includes('quota is exhausted') || message.includes('gemini api quota')) return true;

    const detail = (err.detail || '').toUpperCase();
    return (
        detail.includes('429') ||
        detail.includes('RESOURCE_EXHAUSTED') ||
        detail.includes('EXCEEDED YOUR CURRENT QUOTA')
    );
}

function autofillBannerErrorMessage(result: ResumeAutofillResult): string {
    if (isGeminiQuotaOrRateLimitError(result.diagnostics)) {
        return GEMINI_API_LIMIT_EXCEEDED_MESSAGE;
    }

    const diagnostics = result.diagnostics;
    return (
        diagnostics?.user_message?.trim() ||
        result.warnings.find((warning) => !isNonBlockingAiWarning(warning, result)) ||
        'Name could not be extracted. AI fallback failed — check Gemini configuration.'
    );
}

export function isBlankAutofillValue(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return false;
}

export function normalizeAutofillArray(values: unknown): string[] {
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

export function subtractAutofillArray(currentValues: unknown, autofilledValues: unknown): string[] {
    const current = normalizeAutofillArray(currentValues);
    const autofilled = new Set(normalizeAutofillArray(autofilledValues).map((item) => item.toLowerCase()));
    return current.filter((item) => !autofilled.has(item.toLowerCase()));
}

export function mergeAutofillArray(existingValues: unknown, incomingValues: unknown): string[] {
    const existing = normalizeAutofillArray(existingValues);
    const incoming = normalizeAutofillArray(incomingValues);
    if (existing.length === 0) return incoming;

    const seen = new Set(existing.map((item) => item.toLowerCase()));
    const merged = [...existing];
    for (const item of incoming) {
        const normalized = item.toLowerCase();
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        merged.push(item);
    }
    return merged;
}

function dedupeSecondaryEmails(form: CreateCandidatePayload): CreateCandidatePayload {
    if (!form.primary_email || !form.secondary_emails?.length) return form;
    const primary = form.primary_email.trim().toLowerCase();
    return {
        ...form,
        secondary_emails: form.secondary_emails
            .map((email) => email.trim().toLowerCase())
            .filter((email, index, arr) => email !== primary && arr.indexOf(email) === index),
    };
}

export function isNonBlockingAiWarning(warning: string, result?: ResumeAutofillResult): boolean {
    const missingName =
        result?.diagnostics?.missing_critical_fields?.includes('full_name') || !result?.fields?.full_name;
    if (missingName) return false;

    const upper = warning.toUpperCase();
    const lower = warning.toLowerCase();
    if (upper.endsWith('_NOT_FOUND') || upper === 'SUSPICIOUS_NAME_DETECTED') return true;
    return (
        warning.startsWith(RESUME_WARNING_AI_UNAVAILABLE_PREFIX) ||
        lower.includes('quota') ||
        lower.includes('gemini api quota')
    );
}

export function buildResumeAutofillInfo(result: ResumeAutofillResult): string | null {
    const fieldCount = Object.keys(result.fields || {}).length;
    if (fieldCount > 0) return null;

    const diagnostics = result.diagnostics;
    const userMessage = diagnostics?.user_message?.trim() ?? '';
    if (userMessage && !/partial parse completed|review missing fields/i.test(userMessage)) {
        if (isGeminiQuotaOrRateLimitError(diagnostics)) {
            return GEMINI_API_LIMIT_EXCEEDED_MESSAGE;
        }
        return userMessage;
    }

    const rawWarnings = result.warnings ?? [];
    const displayWarnings = SHOW_AI_ASSISTANCE_BANNER_LINE
        ? rawWarnings
        : rawWarnings.filter((w) => w !== RESUME_WARNING_AI_ASSISTANCE_USED);
    const sourceParts: string[] = [];
    if (result.source?.ai) sourceParts.push('AI-assisted');
    if (result.source?.ai_attempted && !result.source?.ai) sourceParts.push('AI attempted');
    if (result.source?.rules) sourceParts.push('rule-based');
    const sourceLabel = sourceParts.length > 0 ? sourceParts.join(' + ') : 'parser';
    const confidenceLabel =
        typeof result.confidence === 'number'
            ? ` Confidence: ${diagnostics?.confidence_percent ?? Math.round(result.confidence * 100)}%.`
            : '';

    if (displayWarnings.length > 0) {
        return `${displayWarnings[0]} (${sourceLabel}).${confidenceLabel}`;
    }
    return `No candidate details were detected from this resume.${confidenceLabel}`;
}

export function resolveResumeAutofillBanners(result: ResumeAutofillResult): {
    info: string | null;
    error: string | null;
} {
    const diagnostics = result.diagnostics;
    const missingName =
        diagnostics?.missing_critical_fields?.includes('full_name') || !result.fields?.full_name?.trim();
    const llmFailed = Boolean(diagnostics?.llm?.attempted && !diagnostics?.llm?.succeeded);

    if (missingName && llmFailed) {
        return { info: null, error: autofillBannerErrorMessage(result) };
    }

    return { info: buildResumeAutofillInfo(result), error: null };
}

export function clearResumeAutofillFromForm(
    prev: CreateCandidatePayload,
    ctx: ResumeAutofillContext,
): CreateCandidatePayload {
    const autofilled = ctx.previousAutofill;
    if (Object.keys(autofilled).length === 0) return prev;

    const next: CreateCandidatePayload = { ...prev };
    const mutableNext = next as unknown as Record<string, unknown>;
    const base = ctx.autofillBaseForm;

    for (const key of [...RESUME_AUTOFILL_SCALAR_KEYS, ...RESUME_AUTOFILL_ARRAY_KEYS]) {
        if (!(key in autofilled)) continue;
        const baselineValue = base[key];
        if (RESUME_AUTOFILL_ARRAY_KEYS.includes(key as (typeof RESUME_AUTOFILL_ARRAY_KEYS)[number])) {
            if (ctx.userEditedFields.has(key)) {
                mutableNext[key] = subtractAutofillArray(prev[key], autofilled[key]);
            } else {
                mutableNext[key] = Array.isArray(baselineValue) ? [...baselineValue] : [];
            }
            continue;
        }
        if (ctx.userEditedFields.has(key)) continue;
        mutableNext[key] = Array.isArray(baselineValue) ? [...baselineValue] : baselineValue;
    }

    return next;
}

export function applyResumeAutofillToForm(
    prev: CreateCandidatePayload,
    result: ResumeAutofillResult,
    ctx: ResumeAutofillContext,
): { next: CreateCandidatePayload; applied: Partial<CreateCandidatePayload> } {
    const next: CreateCandidatePayload = { ...prev };
    const mutableNext = next as unknown as Record<string, unknown>;
    const applied: Partial<CreateCandidatePayload> = {};
    const mutableApplied = applied as unknown as Record<string, unknown>;
    const previousAutofill = ctx.previousAutofill;

    for (const key of RESUME_AUTOFILL_SCALAR_KEYS) {
        const incoming = result.fields[key];
        const userEdited = ctx.userEditedFields.has(key);
        const wasAutofilled = key in previousAutofill;

        if (userEdited) continue;

        if (!isBlankAutofillValue(incoming) && (wasAutofilled || isBlankAutofillValue(prev[key]))) {
            mutableNext[key] = incoming;
            mutableApplied[key] = incoming;
        } else if (wasAutofilled) {
            mutableNext[key] = ctx.autofillBaseForm[key];
        }
    }

    for (const key of RESUME_AUTOFILL_ARRAY_KEYS) {
        const incoming = normalizeAutofillArray(result.fields[key]);
        const userEdited = ctx.userEditedFields.has(key);
        const wasAutofilled = key in previousAutofill;
        const existing = normalizeAutofillArray(prev[key]);
        const manualOnly = subtractAutofillArray(prev[key], previousAutofill[key]);

        if (userEdited) {
            const refreshed = mergeAutofillArray(manualOnly, incoming);
            next[key] = refreshed as CreateCandidatePayload[typeof key];
            if (incoming.length > 0) {
                applied[key] = incoming as CreateCandidatePayload[typeof key];
            }
            continue;
        }

        if (incoming.length > 0 && (wasAutofilled || existing.length === 0)) {
            next[key] = incoming as CreateCandidatePayload[typeof key];
            applied[key] = incoming as CreateCandidatePayload[typeof key];
        } else if (wasAutofilled) {
            const baselineValue = ctx.autofillBaseForm[key];
            next[key] = Array.isArray(baselineValue)
                ? ([...baselineValue] as CreateCandidatePayload[typeof key])
                : ([] as CreateCandidatePayload[typeof key]);
        }
    }

    return { next: dedupeSecondaryEmails(next), applied };
}

export function mergeAutofillResultIntoForm(
    result: ResumeAutofillResult | null,
    parseError: string | null,
): CreateCandidatePayload {
    const baseline = buildCandidateForm();
    const ctx: ResumeAutofillContext = {
        autofillBaseForm: baseline,
        previousAutofill: {},
        userEditedFields: new Set(),
    };
    if (parseError || !result) return { ...baseline };

    const { next } = applyResumeAutofillToForm(baseline, result, ctx);
    return next;
}
