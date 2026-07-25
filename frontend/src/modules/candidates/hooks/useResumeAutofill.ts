'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreateCandidatePayload, ResumeAutofillResult } from '@/modules/candidates/services/candidateService';
import { candidateService } from '@/modules/candidates/services/candidateService';
import {
    applyResumeAutofillToForm,
    clearResumeAutofillFromForm,
    resolveResumeAutofillBanners,
    type ResumeAutofillFieldKey,
} from '@/modules/candidates/resume/resumeAutofillUtils';
import { getApiError, isAbortError } from '@/lib/apiUtils';

const SHOW_RESUME_FLOW_DIAGNOSTICS = process.env.NEXT_PUBLIC_SHOW_RESUME_FLOW_DIAGNOSTICS === 'true';

export type ResumeFlowDiagnostics = {
    parse_started_at?: string;
    parse_finished_at?: string;
    upload_started_at?: string;
    upload_finished_at?: string;
    parse_method?: string;
    parse_duration_ms?: number;
    upload_duration_ms?: number;
    parse_failed?: boolean;
    upload_failed?: boolean;
};

type UseResumeAutofillOptions = {
    form: CreateCandidatePayload;
    setForm: React.Dispatch<React.SetStateAction<CreateCandidatePayload>>;
    autofillBaseForm: CreateCandidatePayload;
    flowDiagnosticsRef?: React.MutableRefObject<ResumeFlowDiagnostics>;
};

export function useResumeAutofill({
    form,
    setForm,
    autofillBaseForm,
    flowDiagnosticsRef,
}: UseResumeAutofillOptions) {
    const [parsingResume, setParsingResume] = useState(false);
    const [resumeAutofillInfo, setResumeAutofillInfo] = useState<string | null>(null);
    const [resumeAutofillError, setResumeAutofillError] = useState<string | null>(null);

    const resumeAutofilledFieldsRef = useRef<Partial<CreateCandidatePayload>>({});
    const resumeUserEditedFieldsRef = useRef<Set<ResumeAutofillFieldKey>>(new Set());
    const resumeParseGenerationRef = useRef(0);
    const resumeParseAbortRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);
    const autofillBaseFormRef = useRef(autofillBaseForm);

    autofillBaseFormRef.current = autofillBaseForm;

    const logFlowDiagnostics = useCallback(() => {
        if (SHOW_RESUME_FLOW_DIAGNOSTICS && flowDiagnosticsRef) {
            console.debug('resume_flow_diagnostics', flowDiagnosticsRef.current);
        }
    }, [flowDiagnosticsRef]);

    const markResumeFieldEdited = useCallback((key: ResumeAutofillFieldKey) => {
        resumeUserEditedFieldsRef.current.add(key);
    }, []);

    const resetAutofillTracking = useCallback(() => {
        resumeAutofilledFieldsRef.current = {};
        resumeUserEditedFieldsRef.current = new Set();
        resumeParseGenerationRef.current += 1;
        resumeParseAbortRef.current?.abort();
        resumeParseAbortRef.current = null;
        setParsingResume(false);
        setResumeAutofillInfo(null);
        setResumeAutofillError(null);
    }, []);

    const clearResumeAutofill = useCallback(() => {
        const autofilled = resumeAutofilledFieldsRef.current;
        if (Object.keys(autofilled).length === 0) return;

        setForm((prev) =>
            clearResumeAutofillFromForm(prev, {
                autofillBaseForm: autofillBaseFormRef.current,
                previousAutofill: autofilled,
                userEditedFields: resumeUserEditedFieldsRef.current,
            }),
        );

        resumeAutofilledFieldsRef.current = {};
        setResumeAutofillInfo(null);
        setResumeAutofillError(null);
    }, [setForm]);

    const cancelResumeParse = useCallback(() => {
        if (!parsingResume && !resumeParseAbortRef.current) return;
        resumeParseGenerationRef.current += 1;
        resumeParseAbortRef.current?.abort();
        resumeParseAbortRef.current = null;
        setParsingResume(false);
        setResumeAutofillInfo(null);
        setResumeAutofillError(null);
    }, [parsingResume]);

    const applyResumeAutofill = useCallback(
        async (file: File, generation: number, signal?: AbortSignal) => {
            const parseStarted = Date.now();
            if (flowDiagnosticsRef) {
                flowDiagnosticsRef.current = {
                    ...flowDiagnosticsRef.current,
                    parse_started_at: new Date(parseStarted).toISOString(),
                    parse_finished_at: undefined,
                    parse_method: 'parse-resume',
                    parse_duration_ms: undefined,
                    parse_failed: false,
                };
            }
            setParsingResume(true);
            setResumeAutofillError(null);
            setResumeAutofillInfo(null);

            const ownsParseGeneration = () => resumeParseGenerationRef.current === generation;
            const isActiveParse = () => mountedRef.current && ownsParseGeneration() && !signal?.aborted;

            try {
                const result: ResumeAutofillResult = await candidateService.parseResume(file, { signal });
                if (!isActiveParse()) return;

                setForm((prev) => {
                    if (!isActiveParse()) return prev;
                    const { next, applied } = applyResumeAutofillToForm(prev, result, {
                        autofillBaseForm: autofillBaseFormRef.current,
                        previousAutofill: resumeAutofilledFieldsRef.current,
                        userEditedFields: resumeUserEditedFieldsRef.current,
                    });
                    resumeAutofilledFieldsRef.current = applied;
                    return next;
                });

                const banners = resolveResumeAutofillBanners(result);
                setResumeAutofillInfo(banners.info);
                setResumeAutofillError(banners.error);
                if (SHOW_RESUME_FLOW_DIAGNOSTICS && result.diagnostics) {
                    console.info('[resume-parse diagnostics]', result.diagnostics);
                }
            } catch (err) {
                if (!isActiveParse()) return;
                if (isAbortError(err)) return;
                if (flowDiagnosticsRef) {
                    flowDiagnosticsRef.current = {
                        ...flowDiagnosticsRef.current,
                        parse_failed: true,
                    };
                }
                setResumeAutofillError(getApiError(err) || 'Failed to parse resume. You can still fill the form manually.');
            } finally {
                if (ownsParseGeneration()) {
                    const parseFinished = Date.now();
                    if (flowDiagnosticsRef) {
                        flowDiagnosticsRef.current = {
                            ...flowDiagnosticsRef.current,
                            parse_finished_at: new Date(parseFinished).toISOString(),
                            parse_duration_ms: parseFinished - parseStarted,
                        };
                    }
                    logFlowDiagnostics();
                    setParsingResume(false);
                }
            }
        },
        [flowDiagnosticsRef, logFlowDiagnostics, setForm],
    );

    const beginResumeFileChange = useCallback(() => {
        resumeParseGenerationRef.current += 1;
        resumeParseAbortRef.current?.abort();
        resumeParseAbortRef.current = null;
        return resumeParseGenerationRef.current;
    }, []);

    const startResumeAutofill = useCallback(
        (file: File, generation: number) => {
            const controller = new AbortController();
            resumeParseAbortRef.current = controller;
            void applyResumeAutofill(file, generation, controller.signal);
        },
        [applyResumeAutofill],
    );

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            resumeParseGenerationRef.current += 1;
            resumeParseAbortRef.current?.abort();
        };
    }, []);

    return {
        parsingResume,
        resumeAutofillInfo,
        resumeAutofillError,
        setResumeAutofillInfo,
        setResumeAutofillError,
        markResumeFieldEdited,
        resetAutofillTracking,
        clearResumeAutofill,
        cancelResumeParse,
        beginResumeFileChange,
        startResumeAutofill,
    };
}
