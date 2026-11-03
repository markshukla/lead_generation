import { describe, expect, it } from 'vitest';

import {
    GEMINI_API_LIMIT_EXCEEDED_MESSAGE,
    resolveResumeAutofillBanners,
} from '@/modules/candidates/resume/resumeAutofillUtils';
import type {
    ResumeAutofillDiagnostics,
    ResumeAutofillResult,
} from '@/modules/candidates/services/candidateService';

function baseResult(overrides: Partial<ResumeAutofillResult> = {}): ResumeAutofillResult {
    return {
        fields: {},
        warnings: [],
        confidence: 0.25,
        diagnostics: {
            missing_critical_fields: ['full_name'],
            llm: { attempted: true, succeeded: false, configured: true, provider: 'gemini' },
        },
        ...overrides,
    };
}

function quotaDiagnostics(overrides: Partial<ResumeAutofillDiagnostics['llm']> = {}): ResumeAutofillDiagnostics {
    return {
        missing_critical_fields: ['full_name'],
        user_message:
            'Name could not be extracted. Gemini fallback did not return candidate fields. See detail for the provider error. (Confidence: 25%.)',
        llm: {
            attempted: true,
            succeeded: false,
            configured: true,
            provider: 'gemini',
            error: {
                code: 'QUOTA_EXCEEDED',
                title: 'Gemini quota exceeded',
                message: 'Gemini API quota is exhausted. Check billing/limits in Google AI Studio or try again later.',
                detail: '429 You exceeded your current quota',
            },
            ...overrides,
        },
    };
}

describe('resolveResumeAutofillBanners — Gemini quota', () => {
    it('shows exact limit message for QUOTA_EXCEEDED / HTTP 429 in detail', () => {
        const { error } = resolveResumeAutofillBanners(
            baseResult({ diagnostics: quotaDiagnostics() }),
        );
        expect(error).toBe(GEMINI_API_LIMIT_EXCEEDED_MESSAGE);
    });

    it('shows exact limit message for RESOURCE_EXHAUSTED code', () => {
        const diagnostics = quotaDiagnostics();
        diagnostics.llm!.error!.code = 'RESOURCE_EXHAUSTED';
        const { error } = resolveResumeAutofillBanners(baseResult({ diagnostics }));
        expect(error).toBe(GEMINI_API_LIMIT_EXCEEDED_MESSAGE);
    });

    it('keeps timeout user_message when not a quota error', () => {
        const diagnostics: ResumeAutofillDiagnostics = {
            missing_critical_fields: ['full_name'],
            user_message:
                'Name could not be extracted. Gemini request timed out. Retry or increase RESUME_LLM_TIMEOUT_SECONDS. (Confidence: 25%.)',
            llm: {
                attempted: true,
                succeeded: false,
                error: {
                    code: 'TIMEOUT',
                    title: 'Gemini request timed out',
                    message: 'Gemini took too long to respond. Retry or increase RESUME_LLM_TIMEOUT_SECONDS.',
                },
            },
        };
        const { error } = resolveResumeAutofillBanners(baseResult({ diagnostics }));
        expect(error).toContain('timed out');
        expect(error).not.toBe(GEMINI_API_LIMIT_EXCEEDED_MESSAGE);
    });

    it('keeps generic LLM failure message when quota is not indicated', () => {
        const diagnostics: ResumeAutofillDiagnostics = {
            missing_critical_fields: ['full_name'],
            user_message:
                'Name could not be extracted. Gemini fallback did not return candidate fields. See detail for the provider error. (Confidence: 25%.)',
            llm: {
                attempted: true,
                succeeded: false,
                error: {
                    code: 'LLM_ERROR',
                    title: 'AI resume parsing failed',
                    message: 'Gemini fallback did not return candidate fields. See detail for the provider error.',
                    detail: 'LLM returned JSON but no resume fields matched the expected schema.',
                },
            },
        };
        const { error } = resolveResumeAutofillBanners(baseResult({ diagnostics }));
        expect(error).toContain('Gemini fallback did not return candidate fields');
        expect(error).not.toBe(GEMINI_API_LIMIT_EXCEEDED_MESSAGE);
    });
});
