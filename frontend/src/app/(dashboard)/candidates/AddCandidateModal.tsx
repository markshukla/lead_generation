'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo, type ReactNode } from 'react';
import { X, Upload, Eye, Trash2, Plus, Loader2, FileText, FileEdit, ChevronLeft, ExternalLink } from 'lucide-react';
import {
    candidateService,
    Candidate,
    CreateCandidatePayload,
    type CandidateJobLinkWrite,
    type CandidateCreateUploadError,
    type ResumeAutofillResult,
} from '@/modules/candidates/services/candidateService';
import { extractValidationFieldErrors, getApiError, isAbortError } from '@/lib/apiUtils';
import {
    isValidEmail,
    PHONE_EXAMPLE_PLACEHOLDER,
    validateCandidateForm,
    validateCandidateFormField,
    type CandidateFormFieldKey,
} from '@/modules/candidates/validation/candidateValidation';
import { buildCandidateForm } from '@/modules/candidates/candidateFormUtils';
import {
    buildEmbeddedDocumentPreview,
    openDocumentInNewTab,
    pdfPreviewIframeSrc,
} from '@/modules/candidates/utils/documentPreview';
import { cn } from '@/lib/utils';
import { CANDIDATE_STATUS_OPTIONS } from '@/modules/candidates/candidateStatus';
import { jobsService, type Job } from '@/modules/jobs/services/jobsService';
import { companiesService } from '@/modules/companies/services/companiesService';
import { getJobOwnerDisplay } from '@/modules/jobs/jobOwnerDisplay';
import type { JobOwner } from '@/modules/jobs/services/jobsService';
import {
    BulkJobLinkSelectors,
} from '@/modules/candidates/bulk/BulkJobLinkSelectors';
import {
    MultiJobLinkSelectors,
    createJobLinkRowId,
    createEmptyJobLinkRow,
    type JobLinkRow,
} from '@/modules/candidates/components/MultiJobLinkSelectors';
import { buildLeadOptionsFromJobs, jobsForLeadId, mergeJobsByLead } from '@/modules/candidates/jobLinkUtils';
import { useResumeUploadLimits } from '@/hooks/useResumeUploadLimits';
import { validateResumeFileSize } from '@/modules/candidates/utils/resumeUploadValidation';
import type { ResumeUploadLimits } from '@/services/uploadConfigService';

// ─── Add Candidate Modal ─────────────────────────────────────────────────────

const SOURCE_OPTIONS = [
    { value: 'manual', label: 'Manual Entry' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'email', label: 'Email' },
    { value: 'referral', label: 'Referral' },
    { value: 'job_portal', label: 'Job Portal' },
    { value: 'website', label: 'Company Website' },
    { value: 'other', label: 'Other' },
];

const IC = 'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500';
const IC_ERR = 'w-full px-3 py-2.5 text-sm border border-red-400 rounded-lg bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-400';
const LC = 'block text-xs font-semibold text-gray-600 mb-1';
const FILE_INPUT =
    'block w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100 file:cursor-pointer cursor-pointer';

const DOC_ACCEPT =
    '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const RESUME_ACCEPT =
    '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';
const RESUME_ACCEPT_LABEL = 'PDF, DOCX, or TXT';

const DOC_ACTION_PREVIEW =
    'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-200 text-gray-700 bg-white hover:bg-gray-50 transition disabled:opacity-40 disabled:pointer-events-none';
const DOC_ACTION_REMOVE =
    'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-red-200 text-red-600 bg-white hover:bg-red-50 transition';

function collectCandidateJobLinks(rows: JobLinkRow[]): CandidateJobLinkWrite[] {
    const links: CandidateJobLinkWrite[] = [];
    const seen = new Set<number>();
    for (const row of rows) {
        if (row.jobId === '') continue;
        const jobId = Number(row.jobId);
        if (!Number.isFinite(jobId) || seen.has(jobId)) continue;
        seen.add(jobId);
        links.push({
            job_description_id: jobId,
            candidate_coordinator_id:
                row.coordinatorId === '' || row.coordinatorId == null ? null : Number(row.coordinatorId),
        });
    }
    return links;
}

function buildJobLinkPayload(
    rows: JobLinkRow[],
    options: { isEdit: boolean; shouldSyncLinks: boolean },
): Pick<CreateCandidatePayload, 'candidate_job_links'> | Record<string, never> {
    if (!options.shouldSyncLinks) return {};
    const links = collectCandidateJobLinks(rows);
    if (links.length > 0) return { candidate_job_links: links };
    if (options.isEdit) return { candidate_job_links: [] };
    return {};
}

function isAcceptedResumeFile(file: File): boolean {
    const name = file.name.toLowerCase();
    const type = file.type.toLowerCase();
    return (
        name.endsWith('.pdf') ||
        name.endsWith('.docx') ||
        name.endsWith('.txt') ||
        type === 'application/pdf' ||
        type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        type === 'text/plain'
    );
}
function CandidateDocumentSlot({
    label,
    file,
    onFileChange,
    savedUrl,
    stripSaved,
    onStripSaved,
    error,
    inputKey,
}: {
    label: ReactNode;
    file: File | null;
    onFileChange: (f: File | null) => void;
    savedUrl?: string | null;
    stripSaved: boolean;
    onStripSaved: () => void;
    error?: string;
    inputKey: number;
}) {
    const hasSavedShowing = Boolean(savedUrl && !stripSaved);
    const canPreview = Boolean(file || hasSavedShowing);
    const displayName = file?.name ?? (hasSavedShowing ? (savedUrl?.split('/').pop() || 'Saved file') : null);

    const handlePreview = () => {
        void openDocumentInNewTab({
            file,
            savedHref: savedUrl && !stripSaved ? savedUrl : null,
        });
    };

    const handleRemove = () => {
        if (file) {
            onFileChange(null);
            return;
        }
        if (hasSavedShowing) onStripSaved();
    };

    const showRemove = Boolean(file || hasSavedShowing);

    return (
        <div>
            <label className={`${LC} inline-flex items-center gap-1.5`}>{label}</label>
            <input
                key={inputKey}
                type="file"
                accept={DOC_ACCEPT}
                onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
                className={FILE_INPUT}
            />
            {displayName && (
                <p className="text-xs text-gray-500 mt-1 truncate" title={displayName}>
                    {displayName}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-2 mt-2">
                <button type="button" onClick={handlePreview} disabled={!canPreview} className={DOC_ACTION_PREVIEW}>
                    <Eye className="w-3.5 h-3.5" aria-hidden />
                    Preview
                </button>
                {showRemove && (
                    <button type="button" onClick={handleRemove} className={DOC_ACTION_REMOVE}>
                        <Trash2 className="w-3.5 h-3.5" aria-hidden />
                        Remove
                    </button>
                )}
            </div>
            {stripSaved && savedUrl && (
                <p className="text-[11px] text-amber-600 mt-1.5">Saved document will be removed when you save.</p>
            )}
            {error && <p className="text-xs text-red-500 mt-0.5">{error}</p>}
        </div>
    );
}

/** Resume upload in Add/Edit candidate modal header — hidden input + styled surface (no native file widget in the chrome). */
function AddCandidateModalResumeCard({
    file,
    onFileChange,
    savedUrl,
    stripSaved,
    onStripSaved,
    onCancelStrip,
    error,
    inputKey,
    lockAttachment = false,
    disabled = false,
    onPreview,
    previewLoading = false,
    onRejectedFile,
    onLockedRemove,
    resumeUploadLimits,
}: {
    file: File | null;
    onFileChange: (f: File | null) => void;
    savedUrl?: string | null;
    stripSaved: boolean;
    onStripSaved: () => void;
    /** Undo “remove on save” without closing the modal. */
    onCancelStrip?: () => void;
    error?: string;
    inputKey: number;
    lockAttachment?: boolean;
    disabled?: boolean;
    onPreview: () => void | Promise<void>;
    previewLoading?: boolean;
    onRejectedFile?: (message: string) => void;
    onLockedRemove?: () => void;
    resumeUploadLimits?: ResumeUploadLimits;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [isDraggingOver, setIsDraggingOver] = useState(false);
    const hasSavedShowing = Boolean(savedUrl && !stripSaved);
    const canPreview = Boolean(file || hasSavedShowing);
    const displayName = file?.name ?? (hasSavedShowing ? (savedUrl?.split('/').pop() || 'Saved resume') : null);
    const hasAttachment = Boolean(file || hasSavedShowing);
    const subtitle =
        stripSaved && savedUrl
            ? 'Marked for removal on save — attach a file to replace.'
            : displayName ?? `${RESUME_ACCEPT_LABEL} — attach a file`;

    const chooseFile = (nextFile: File | null) => {
        if (disabled) return;
        if (nextFile && !isAcceptedResumeFile(nextFile)) {
            onRejectedFile?.(`Only ${RESUME_ACCEPT_LABEL} resumes are supported.`);
            return;
        }
        if (nextFile) {
            const sizeError = validateResumeFileSize(nextFile, resumeUploadLimits);
            if (sizeError) {
                onRejectedFile?.(sizeError);
                return;
            }
        }
        onFileChange(nextFile);
    };

    const handlePreview = () => {
        void onPreview();
    };

    const handleRemove = () => {
        if (disabled) return;
        if (file) {
            chooseFile(null);
            return;
        }
        if (hasSavedShowing) onStripSaved();
    };

    const dragEnabled = !lockAttachment && !disabled;

    return (
        <div className="w-full min-w-0 sm:w-[min(100%,17.5rem)] shrink-0">
            <div
                onDragEnter={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    setIsDraggingOver(true);
                }}
                onDragOver={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    setIsDraggingOver(true);
                }}
                onDragLeave={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    const relatedTarget = e.relatedTarget;
                    if (relatedTarget instanceof Node && e.currentTarget.contains(relatedTarget)) return;
                    setIsDraggingOver(false);
                }}
                onDrop={(e) => {
                    if (!dragEnabled) return;
                    e.preventDefault();
                    setIsDraggingOver(false);
                    chooseFile(e.dataTransfer.files?.[0] ?? null);
                }}
                className={cn(
                    'rounded-xl border p-3 shadow-sm transition-colors',
                    isDraggingOver
                        ? 'border-purple-300 bg-purple-50/60'
                        : error
                        ? 'border-red-200 bg-red-50/40'
                        : 'border-gray-200/90 bg-gradient-to-b from-gray-50/90 to-white'
                )}
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                            <FileText className="h-4 w-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                            <p className="text-xs font-semibold text-gray-900">Resume</p>
                            <p
                                className={cn(
                                    'text-[11px] leading-snug truncate',
                                    stripSaved && savedUrl ? 'text-amber-700/90' : 'text-gray-500'
                                )}
                                title={subtitle}
                            >
                                {subtitle}
                            </p>
                        </div>
                    </div>
                    {stripSaved && savedUrl ? (
                        <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                            Removing
                        </span>
                    ) : hasAttachment ? (
                        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                            {lockAttachment ? 'Bulk file' : 'Attached'}
                        </span>
                    ) : null}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {lockAttachment ? (
                        <>
                            <button
                                type="button"
                                onClick={handlePreview}
                                disabled={!canPreview || previewLoading}
                                title="Preview"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                            >
                                {previewLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                ) : (
                                    <Eye className="h-4 w-4" aria-hidden />
                                )}
                                <span className="sr-only">Preview resume</span>
                            </button>
                            {onLockedRemove && (
                                <button
                                    type="button"
                                    onClick={onLockedRemove}
                                    disabled={disabled}
                                    title="Skip this resume"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-white text-red-600 shadow-sm hover:bg-red-50 disabled:pointer-events-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-1"
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    <span className="sr-only">Skip this resume</span>
                                </button>
                            )}
                        </>
                    ) : (
                        <>
                            <input
                                key={inputKey}
                                ref={inputRef}
                                type="file"
                                accept={RESUME_ACCEPT}
                                className="sr-only"
                                disabled={disabled}
                                onChange={(e) => {
                                    chooseFile(e.target.files?.[0] ?? null);
                                    e.target.value = '';
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => inputRef.current?.click()}
                                disabled={disabled}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-purple-700 shadow-sm hover:bg-purple-50/80 disabled:pointer-events-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                            >
                                <Upload className="h-3.5 w-3.5" aria-hidden />
                                {hasAttachment ? 'Replace' : 'Attach file'}
                            </button>
                            <button
                                type="button"
                                onClick={handlePreview}
                                disabled={!canPreview || previewLoading}
                                title="Preview"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                            >
                                {previewLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                ) : (
                                    <Eye className="h-4 w-4" aria-hidden />
                                )}
                                <span className="sr-only">Preview resume</span>
                            </button>
                            {(file || hasSavedShowing) && (
                                <button
                                    type="button"
                                    onClick={handleRemove}
                                    title="Remove"
                                    disabled={disabled}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-white text-red-600 shadow-sm hover:bg-red-50 disabled:pointer-events-none disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-1"
                                >
                                    <Trash2 className="h-4 w-4" aria-hidden />
                                    <span className="sr-only">Remove resume</span>
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>
            {stripSaved && savedUrl && (
                <div className="mt-1.5 flex flex-col gap-1">
                    <p className="text-[11px] text-amber-800">Saved resume will be removed when you save.</p>
                    {onCancelStrip && (
                        <button
                            type="button"
                            onClick={onCancelStrip}
                            className="self-start text-[11px] font-semibold text-purple-700 hover:text-purple-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded"
                        >
                            Keep saved resume
                        </button>
                    )}
                </div>
            )}
            {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
        </div>
    );
}

function SectionTitle({ title }: { title: string }) {
    return <h3 className="text-xs font-bold text-purple-700 uppercase tracking-wider mb-3 pb-1 border-b border-purple-100">{title}</h3>;
}
function isBlankAutofillValue(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return false;
}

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

function subtractAutofillArray(currentValues: unknown, autofilledValues: unknown): string[] {
    const current = normalizeAutofillArray(currentValues);
    const autofilled = new Set(normalizeAutofillArray(autofilledValues).map((item) => item.toLowerCase()));
    return current.filter((item) => !autofilled.has(item.toLowerCase()));
}

function mergeAutofillArray(existingValues: unknown, incomingValues: unknown): string[] {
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

/** Set NEXT_PUBLIC_SHOW_RESUME_CONFIDENCE=true to show the parse confidence line in the Add Candidate resume banner. */
const SHOW_RESUME_CONFIDENCE = process.env.NEXT_PUBLIC_SHOW_RESUME_CONFIDENCE === 'true';

/** Must match apps.candidates.services.resume_service.AI_FALLBACK_USED_MESSAGE */
const RESUME_WARNING_AI_ASSISTANCE_USED = 'AI assistance was used to complete missing fields.';
const RESUME_WARNING_AI_UNAVAILABLE_PREFIX = 'AI assistance was attempted but returned no result';

function isNonBlockingAiWarning(warning: string, result?: ResumeAutofillResult): boolean {
    const missingName = result?.diagnostics?.missing_critical_fields?.includes('full_name')
        || !result?.fields?.full_name;
    if (missingName) {
        return false;
    }

    const upper = warning.toUpperCase();
    const lower = warning.toLowerCase();
    if (
        upper.endsWith('_NOT_FOUND') ||
        upper === 'SUSPICIOUS_NAME_DETECTED'
    ) {
        return true;
    }
    return (
        warning.startsWith(RESUME_WARNING_AI_UNAVAILABLE_PREFIX) ||
        lower.includes('quota') ||
        lower.includes('gemini api quota')
    );
}

/** Set to true to show the “AI assistance was used…” line in the autofill info banner. */
const SHOW_AI_ASSISTANCE_BANNER_LINE = process.env.NEXT_PUBLIC_SHOW_RESUME_AI_ASSISTANCE_BANNER === 'true';
const SHOW_RESUME_FLOW_DIAGNOSTICS = process.env.NEXT_PUBLIC_SHOW_RESUME_FLOW_DIAGNOSTICS === 'true';

type ResumeFlowDiagnostics = {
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

function resolveResumeAutofillBanners(result: ResumeAutofillResult): { info: string | null; error: string | null } {
    const diagnostics = result.diagnostics;
    const missingName =
        diagnostics?.missing_critical_fields?.includes('full_name') ||
        !result.fields?.full_name?.trim();
    const llmFailed = Boolean(diagnostics?.llm?.attempted && !diagnostics?.llm?.succeeded);

    if (missingName && llmFailed) {
        const errorMessage =
            diagnostics?.user_message?.trim() ||
            result.warnings.find((warning) => !isNonBlockingAiWarning(warning, result)) ||
            'Name could not be extracted. AI fallback failed — check Gemini configuration.';
        return { info: null, error: errorMessage };
    }

    return { info: buildResumeAutofillInfo(result), error: null };
}

function buildResumeAutofillInfo(result: ResumeAutofillResult): string | null {
    const fieldCount = Object.keys(result.fields || {}).length;
    if (fieldCount > 0) {
        return null;
    }

    const diagnostics = result.diagnostics;
    const userMessage = diagnostics?.user_message?.trim() ?? '';
    if (userMessage && !/partial parse completed|review missing fields/i.test(userMessage)) {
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

export type AddCandidateBulkContext = {
    stepKey: string;
    indexLabel: string;
    initialForm: CreateCandidatePayload;
    fixedResumeFile: File;
    parseInfoMessage: string | null;
    parseErrorBanner: string | null;
    showBack: boolean;
    isLast: boolean;
    priorVerifiedLowerEmails: string[];
    /** When set, the next save updates this draft instead of creating a new row. */
    savedCandidateId?: number | null;
    /**
     * Session defaults + job catalog for linking after each verified save (not applied during parsing).
     * Per-step selections reset from sessionDefaults when stepKey changes.
     */
    bulkJobLink?: {
        availableJobs: Job[];
        sessionDefaults: { leadId: number | null; jobDescriptionId: number | null };
    };
    onCancel: () => void;
    onBack: () => void;
    onSkip: () => void;
    onSaveAndNext: (p: {
        form: CreateCandidatePayload;
        resumeFile: File;
        offerLetterFile: File | null;
        /** Create CandidateJobCorelation after candidate write when provided */
        jobDescriptionId?: number;
    }) => Promise<void>;
};

export function AddCandidateModal({
    onClose,
    onSuccess,
    initialData,
    bulkContext,
}: {
    onClose: () => void;
    onSuccess: (c: Candidate, isEdit?: boolean) => void;
    initialData?: Candidate;
    bulkContext?: AddCandidateBulkContext;
}) {
    const { data: resumeUploadLimits } = useResumeUploadLimits();
    const [form, setForm] = useState<CreateCandidatePayload>(buildCandidateForm(initialData));
    const [secondaryEmailInput, setSecondaryEmailInput] = useState('');
    const [skillInput, setSkillInput] = useState('');
    const [tagInput, setTagInput] = useState('');
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [offerLetterFile, setOfferLetterFile] = useState<File | null>(null);
    const [stripExistingResume, setStripExistingResume] = useState(false);
    const [stripExistingOfferLetter, setStripExistingOfferLetter] = useState(false);
    const [resumeInputKey, setResumeInputKey] = useState(0);
    const [offerLetterInputKey, setOfferLetterInputKey] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [parsingResume, setParsingResume] = useState(false);
    const [resumeAutofillInfo, setResumeAutofillInfo] = useState<string | null>(null);
    const [resumeAutofillError, setResumeAutofillError] = useState<string | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [detailDocUrls, setDetailDocUrls] = useState<{ resume?: string | null; offer_letter?: string | null }>({});
    const [resumeAutofillBaseForm, setResumeAutofillBaseForm] = useState<CreateCandidatePayload>(buildCandidateForm(initialData));
    const [createdCandidateRetryId, setCreatedCandidateRetryId] = useState<number | string | null>(null);
    const resumeAutofilledFieldsRef = useRef<Partial<CreateCandidatePayload>>({});
    const resumeUserEditedFieldsRef = useRef<Set<keyof CreateCandidatePayload>>(new Set());
    const resumeParseGenerationRef = useRef(0);
    const resumeParseAbortRef = useRef<AbortController | null>(null);
    const resumePreviewGenerationRef = useRef(0);
    const mountedRef = useRef(true);
    /** Avoid wiping in-progress autofill/edits when the init effect re-runs for the same add/edit session. */
    const formInitSessionKeyRef = useRef<string | null>(null);
    /** Detail fetch finished for this session — allows retry after Strict Mode abort without re-resetting the form. */
    const detailFetchCompletedRef = useRef<string | null>(null);
    const lastBulkStepKeyRef = useRef<string | null>(null);
    const backdropPointerDownRef = useRef(false);
    const onCloseRef = useRef(onClose);
    const bulkCancelRef = useRef(bulkContext?.onCancel);
    onCloseRef.current = onClose;
    bulkCancelRef.current = bulkContext?.onCancel;
    const flowDiagnosticsRef = useRef<ResumeFlowDiagnostics>({});
    const isBulkImport = Boolean(bulkContext);

    /** Inline resume iframe — blob URLs created here must be revoked on close/unmount */
    const resumePreviewRevokeRef = useRef<(() => void) | null>(null);
    const [resumePreviewUrl, setResumePreviewUrl] = useState<string | null>(null);
    const [resumePreviewSandboxed, setResumePreviewSandboxed] = useState(false);
    const [resumePreviewLoading, setResumePreviewLoading] = useState(false);

    /** Per-row job link (bulk import); re-seeded when advancing to another candidate step */
    const [bulkLinkLeadId, setBulkLinkLeadId] = useState<number | ''>('');
    const [bulkLinkJobId, setBulkLinkJobId] = useState<number | ''>('');

    /** Manual add/edit: job postings available for linking (jobs-first, not all CRM leads). */
    const [linkableJobs, setLinkableJobs] = useState<Job[]>([]);
    const [linkableJobsLoading, setLinkableJobsLoading] = useState(false);
    const [linkableJobsError, setLinkableJobsError] = useState<string | null>(null);
    const [coordinatorOptions, setCoordinatorOptions] = useState<JobOwner[]>([]);
    const [coordinatorsLoading, setCoordinatorsLoading] = useState(false);
    const [jobLinkRows, setJobLinkRows] = useState<JobLinkRow[]>(() => [createEmptyJobLinkRow()]);
    const [detailLinksLoadState, setDetailLinksLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
    const jobLinksTouchedRef = useRef(false);
    const pendingLeadJobFetchRef = useRef<Set<number>>(new Set());
    const linkableLeadOptions = useMemo(() => buildLeadOptionsFromJobs(linkableJobs), [linkableJobs]);

    const handleJobLinkRowsChange = useCallback((rows: JobLinkRow[]) => {
        jobLinksTouchedRef.current = true;
        setJobLinkRows(rows);
    }, []);

    const dismissResumePreview = useCallback(() => {
        resumePreviewGenerationRef.current += 1;
        resumePreviewRevokeRef.current?.();
        resumePreviewRevokeRef.current = null;
        setResumePreviewUrl(null);
        setResumePreviewSandboxed(false);
        setResumePreviewLoading(false);
    }, []);

    const logFlowDiagnostics = useCallback(() => {
        if (SHOW_RESUME_FLOW_DIAGNOSTICS) {
            console.debug('resume_flow_diagnostics', flowDiagnosticsRef.current);
        }
    }, []);

    const cancelResumeParse = useCallback(() => {
        if (!parsingResume && !resumeParseAbortRef.current) return;
        resumeParseGenerationRef.current += 1;
        resumeParseAbortRef.current?.abort();
        resumeParseAbortRef.current = null;
        setParsingResume(false);
        setResumeAutofillInfo(null);
        setResumeAutofillError(null);
    }, [parsingResume]);

    const closeOrCancel = useCallback(() => {
        if (submitting) return;
        if (parsingResume) {
            cancelResumeParse();
        }
        dismissResumePreview();
        if (bulkCancelRef.current) bulkCancelRef.current();
        else onCloseRef.current();
    }, [cancelResumeParse, dismissResumePreview, parsingResume, submitting]);

    const openResumePreview = useCallback(async () => {
        const savedHref =
            (detailDocUrls.resume ?? initialData?.resume) && !stripExistingResume
                ? (detailDocUrls.resume ?? initialData?.resume ?? null)
                : null;
        if (!resumeFile && !savedHref) return;

        dismissResumePreview();
        const previewGeneration = resumePreviewGenerationRef.current;
        setResumePreviewLoading(true);

        try {
            const preview = await buildEmbeddedDocumentPreview({
                file: resumeFile,
                savedHref,
            });
            if (!mountedRef.current || resumePreviewGenerationRef.current !== previewGeneration) {
                preview.revoke();
                return;
            }
            resumePreviewRevokeRef.current = preview.revoke;
            setResumePreviewSandboxed(preview.sandboxed);
            setResumePreviewUrl(preview.url);
        } catch {
            if (mountedRef.current && resumePreviewGenerationRef.current === previewGeneration) {
                setResumeAutofillError('Could not preview this resume. Try opening it in a new tab.');
            }
        } finally {
            if (mountedRef.current && resumePreviewGenerationRef.current === previewGeneration) {
                setResumePreviewLoading(false);
            }
        }
    }, [
        dismissResumePreview,
        detailDocUrls.resume,
        initialData?.resume,
        resumeFile,
        stripExistingResume,
    ]);

    const openResumeInNewTabFallback = useCallback(() => {
        const savedHref =
            (detailDocUrls.resume ?? initialData?.resume) && !stripExistingResume
                ? (detailDocUrls.resume ?? initialData?.resume ?? null)
                : null;
        void openDocumentInNewTab({
            file: resumeFile,
            savedHref,
        });
    }, [detailDocUrls.resume, initialData?.resume, resumeFile, stripExistingResume]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            resumeParseGenerationRef.current += 1;
            resumeParseAbortRef.current?.abort();
            resumePreviewRevokeRef.current?.();
        };
    }, []);

    useEffect(() => {
        const hasSaved = Boolean((detailDocUrls.resume ?? initialData?.resume) && !stripExistingResume);
        if (!resumeFile && !hasSaved) {
            dismissResumePreview();
        }
    }, [
        dismissResumePreview,
        detailDocUrls.resume,
        initialData?.resume,
        resumeFile,
        stripExistingResume,
    ]);

    useEffect(() => {
        if (isBulkImport) return;
        const sessionKey = String(initialData?.id ?? 'new');

        if (formInitSessionKeyRef.current !== sessionKey) {
            formInitSessionKeyRef.current = sessionKey;
            detailFetchCompletedRef.current = null;

            const baseline = buildCandidateForm(initialData);
            setForm(baseline);
            setResumeAutofillBaseForm(baseline);
            setSecondaryEmailInput('');
            setSkillInput('');
            setTagInput('');
            setResumeFile(null);
            setOfferLetterFile(null);
            setStripExistingResume(false);
            setStripExistingOfferLetter(false);
            setParsingResume(false);
            setResumeAutofillInfo(null);
            setResumeAutofillError(null);
            setCreatedCandidateRetryId(null);
            resumeParseGenerationRef.current += 1;
            resumeParseAbortRef.current?.abort();
            resumeParseAbortRef.current = null;
            resumeAutofilledFieldsRef.current = {};
            resumeUserEditedFieldsRef.current = new Set();
            setErrors({});
            setJobLinkRows([createEmptyJobLinkRow()]);
            setDetailLinksLoadState('idle');
            jobLinksTouchedRef.current = false;
        }

        if (!initialData?.id) {
            setLoadingDetail(false);
            setDetailLinksLoadState('idle');
            return;
        }

        if (detailFetchCompletedRef.current === sessionKey) {
            setLoadingDetail(false);
            return;
        }

        let cancelled = false;
        setLoadingDetail(true);
        setDetailLinksLoadState('loading');

        (async () => {
            try {
                const c = await candidateService.getCandidate(initialData.id);
                if (!cancelled) {
                    const baseline = buildCandidateForm(c);
                    setForm(baseline);
                    setResumeAutofillBaseForm(baseline);
                    const postings = c.linked_job_postings ?? [];
                    if (postings.length > 0) {
                        setJobLinkRows(
                            postings.map((posting) => ({
                                id: createJobLinkRowId(),
                                leadId: posting.lead_id,
                                jobId: posting.job_description_id,
                                coordinatorId: posting.candidate_coordinator_id ?? '',
                                readOnly: posting.is_linkable === false,
                                companyLabel: posting.company_name,
                                jobTitleLabel: posting.job_title,
                                coordinatorLabel: posting.candidate_coordinator
                                    ? getJobOwnerDisplay(posting.candidate_coordinator).compactLabel
                                    : undefined,
                                status: posting.status,
                                isArchived: posting.is_archived,
                            })),
                        );
                    } else {
                        setJobLinkRows([createEmptyJobLinkRow()]);
                    }
                    jobLinksTouchedRef.current = false;
                    setDetailLinksLoadState('loaded');
                    detailFetchCompletedRef.current = sessionKey;
                }
            } catch {
                if (!cancelled) {
                    setDetailLinksLoadState('error');
                    detailFetchCompletedRef.current = null;
                }
            } finally {
                if (!cancelled) setLoadingDetail(false);
            }
        })();

        // Depend on candidate id only: `initialData` is often a new object reference each parent
        // render; re-running would clear company/job link state after the user selects a posting.
        return () => {
            cancelled = true;
        };
    }, [initialData?.id, isBulkImport]);

    useEffect(() => {
        if (isBulkImport) return;
        const controller = new AbortController();
        setCoordinatorsLoading(true);
        void (async () => {
            try {
                const members = await companiesService.getMembers({ signal: controller.signal });
                if (controller.signal.aborted) return;
                setCoordinatorOptions(
                    members
                        .map((row) => row.user)
                        .filter((user): user is JobOwner => Boolean(user?.id)),
                );
            } catch (e) {
                if (controller.signal.aborted || isAbortError(e)) return;
                setCoordinatorOptions([]);
            } finally {
                if (!controller.signal.aborted) setCoordinatorsLoading(false);
            }
        })();
        return () => {
            controller.abort();
        };
    }, [isBulkImport]);

    useEffect(() => {
        if (isBulkImport) return;
        const controller = new AbortController();
        setLinkableJobsLoading(true);
        setLinkableJobsError(null);
        void (async () => {
            try {
                const jobs = await jobsService.listForLinking({ signal: controller.signal });
                if (controller.signal.aborted) return;
                setLinkableJobs(jobs);
                setLinkableJobsError(null);
            } catch (e) {
                if (controller.signal.aborted || isAbortError(e)) return;
                setLinkableJobs([]);
                setLinkableJobsError(getApiError(e) || 'Failed to load job postings.');
            } finally {
                if (!controller.signal.aborted) setLinkableJobsLoading(false);
            }
        })();
        return () => {
            controller.abort();
        };
    }, [isBulkImport]);

    /** If a selected client is missing from the cached job list, fetch that client's postings. */
    useEffect(() => {
        if (isBulkImport) return;
        const leadIds = [
            ...new Set(
                jobLinkRows
                    .filter((row) => !row.readOnly)
                    .map((row) => row.leadId)
                    .filter((id): id is number => id !== ''),
            ),
        ];
        for (const leadId of leadIds) {
            if (jobsForLeadId(linkableJobs, leadId).length > 0) continue;
            if (pendingLeadJobFetchRef.current.has(leadId)) continue;
            pendingLeadJobFetchRef.current.add(leadId);
            const controller = new AbortController();
            void (async () => {
                try {
                    const res = await jobsService.getJobs(
                        { lead_id: leadId, size: 100, status: 'open' },
                        { signal: controller.signal, timeout: 60_000 },
                    );
                    if (controller.signal.aborted) return;
                    const batch = res.results ?? [];
                    if (batch.length > 0) {
                        setLinkableJobs((prev) => mergeJobsByLead(prev, batch));
                    }
                } catch (e) {
                    if (controller.signal.aborted || isAbortError(e)) return;
                } finally {
                    pendingLeadJobFetchRef.current.delete(leadId);
                }
            })();
        }
    }, [isBulkImport, jobLinkRows, linkableJobs]);

    useEffect(() => {
        if (!bulkContext) return;
        const stepKey = bulkContext.stepKey;
        if (lastBulkStepKeyRef.current === stepKey) return;
        lastBulkStepKeyRef.current = stepKey;

        // Snapshot before clearing: bulk nav reuses this modal instance, so iframe blob URL must match the active file.
        const hadResumePreviewOpen = resumePreviewUrl !== null || resumePreviewLoading;

        dismissResumePreview();

        setForm(bulkContext.initialForm);
        setResumeAutofillBaseForm(buildCandidateForm());
        setSecondaryEmailInput('');
        setSkillInput('');
        setTagInput('');
        setResumeFile(bulkContext.fixedResumeFile);
        setOfferLetterFile(null);
        setStripExistingResume(false);
        setStripExistingOfferLetter(false);
        setResumeInputKey((k) => k + 1);
        setOfferLetterInputKey(0);
        setParsingResume(false);
        setResumeAutofillInfo(bulkContext.parseInfoMessage);
        setResumeAutofillError(bulkContext.parseErrorBanner);
        setCreatedCandidateRetryId(null);
        resumeParseGenerationRef.current += 1;
        resumeParseAbortRef.current?.abort();
        resumeParseAbortRef.current = null;
        resumeAutofilledFieldsRef.current = {};
        resumeUserEditedFieldsRef.current = new Set();
        setErrors({});
        setLoadingDetail(false);
        setDetailDocUrls({});

        if (hadResumePreviewOpen && bulkContext.fixedResumeFile) {
            void buildEmbeddedDocumentPreview({ file: bulkContext.fixedResumeFile })
                .then((preview) => {
                    if (!mountedRef.current) {
                        preview.revoke();
                        return;
                    }
                    resumePreviewRevokeRef.current = preview.revoke;
                    setResumePreviewSandboxed(preview.sandboxed);
                    setResumePreviewUrl(preview.url);
                })
                .catch(() => {
                    resumePreviewRevokeRef.current = null;
                });
        }
        // Intentionally only stepKey: `bulkContext` is a new object every parent render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bulkContext?.stepKey]);

    const bulkPrevStepKeyRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        const bjl = bulkContext?.bulkJobLink;
        const sk = bulkContext?.stepKey;
        if (!bulkContext || !bjl || !sk) {
            bulkPrevStepKeyRef.current = undefined;
            setBulkLinkLeadId('');
            setBulkLinkJobId('');
            return;
        }
        const sd = bjl.sessionDefaults;
        const nextL = sd.leadId != null ? sd.leadId : '';
        const nextJ = sd.jobDescriptionId != null ? sd.jobDescriptionId : '';
        const prevSk = bulkPrevStepKeyRef.current;
        bulkPrevStepKeyRef.current = sk;

        const advancedToNewRow = prevSk !== undefined && prevSk !== sk;

        if (advancedToNewRow) {
            setBulkLinkLeadId(nextL);
            setBulkLinkJobId(nextJ);
            return;
        }

        if (prevSk === undefined && (nextL !== '' || nextJ !== '')) {
            setBulkLinkLeadId(nextL);
            setBulkLinkJobId(nextJ);
            return;
        }

        setBulkLinkLeadId((p) => (p === '' && nextL !== '' ? nextL : p));
        setBulkLinkJobId((p) => (p === '' && nextJ !== '' ? nextJ : p));
    }, [
        bulkContext?.bulkJobLink?.sessionDefaults.jobDescriptionId,
        bulkContext?.bulkJobLink?.sessionDefaults.leadId,
        bulkContext?.stepKey,
    ]);

    useEffect(() => {
        if (bulkContext) {
            setDetailDocUrls({});
            return;
        }
        if (!initialData?.id) {
            setDetailDocUrls({});
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const c = await candidateService.getCandidate(initialData.id);
                if (!cancelled) {
                    setDetailDocUrls({
                        resume: c.resume ?? null,
                        offer_letter: c.offer_letter ?? null,
                    });
                }
            } catch {
                if (!cancelled) setDetailDocUrls({});
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [initialData?.id, bulkContext]);

    const markResumeFieldEdited = useCallback((key: keyof CreateCandidatePayload) => {
        resumeUserEditedFieldsRef.current.add(key);
    }, []);

    const clearResumeAutofill = useCallback(() => {
        const autofilled = resumeAutofilledFieldsRef.current;
        if (Object.keys(autofilled).length === 0) return;

        setForm((prev) => {
            const next: CreateCandidatePayload = { ...prev };
            const mutableNext = next as unknown as Record<string, unknown>;
            const base = resumeAutofillBaseForm;

            for (const key of [...RESUME_AUTOFILL_SCALAR_KEYS, ...RESUME_AUTOFILL_ARRAY_KEYS]) {
                if (!(key in autofilled)) continue;
                const baselineValue = base[key];
                if (RESUME_AUTOFILL_ARRAY_KEYS.includes(key as (typeof RESUME_AUTOFILL_ARRAY_KEYS)[number])) {
                    if (resumeUserEditedFieldsRef.current.has(key)) {
                        mutableNext[key] = subtractAutofillArray(prev[key], autofilled[key]);
                    } else {
                        mutableNext[key] = Array.isArray(baselineValue) ? [...baselineValue] : [];
                    }
                    continue;
                }
                if (resumeUserEditedFieldsRef.current.has(key)) continue;
                mutableNext[key] = Array.isArray(baselineValue) ? [...baselineValue] : baselineValue;
            }

            return next;
        });

        resumeAutofilledFieldsRef.current = {};
        setResumeAutofillInfo(null);
        setResumeAutofillError(null);
    }, [resumeAutofillBaseForm]);

    const upd = (k: keyof CreateCandidatePayload, v: CreateCandidatePayload[keyof CreateCandidatePayload]) => {
        setForm(p => ({ ...p, [k]: v }));
        setErrors(p => ({ ...p, [k]: '' }));
        markResumeFieldEdited(k);
    };

    const blurValidate = (field: CandidateFormFieldKey) => {
        const msg = validateCandidateFormField(field, form, secondaryEmailInput);
        setErrors((p) => ({ ...p, [field]: msg ?? '' }));
    };

    const addSkill = () => {
        const v = skillInput.trim();
        if (v && !form.skills?.includes(v)) { upd('skills', [...(form.skills || []), v]); setSkillInput(''); }
    };
    const addSecondaryEmail = () => {
        const raw = secondaryEmailInput.trim();
        const v = raw.toLowerCase();
        if (!raw) return;
        if (!isValidEmail(raw)) {
            setErrors((p) => ({ ...p, secondary_email_input: 'Enter a valid email address (e.g. name@example.com).' }));
            return;
        }
        setErrors((p) => ({ ...p, secondary_email_input: '' }));
        if (form.secondary_emails?.includes(v)) {
            setErrors((p) => ({ ...p, secondary_email_input: 'This email is already listed.' }));
            return;
        }
        if (v === form.primary_email?.trim().toLowerCase()) {
            setErrors((p) => ({ ...p, secondary_email_input: 'This matches the primary email.' }));
            return;
        }
        upd('secondary_emails', [...(form.secondary_emails || []), v]);
        setSecondaryEmailInput('');
    };
    const addTag = () => {
        const v = tagInput.trim();
        if (v && !form.tags?.includes(v)) { upd('tags', [...(form.tags || []), v]); setTagInput(''); }
    };

    const applyResumeAutofill = useCallback(async (file: File, generation: number, signal?: AbortSignal) => {
        const parseStarted = Date.now();
        flowDiagnosticsRef.current = {
            ...flowDiagnosticsRef.current,
            parse_started_at: new Date(parseStarted).toISOString(),
            parse_finished_at: undefined,
            parse_method: 'parse-resume',
            parse_duration_ms: undefined,
            parse_failed: false,
        };
        setParsingResume(true);
        setResumeAutofillError(null);
        setResumeAutofillInfo(null);
        const ownsParseGeneration = () => resumeParseGenerationRef.current === generation;
        const isActiveParse = () =>
            mountedRef.current && ownsParseGeneration() && !signal?.aborted;
        try {
            const result: ResumeAutofillResult = await candidateService.parseResume(file, { signal });
            if (!isActiveParse()) return;
            setForm((prev) => {
                if (!isActiveParse()) return prev;
                const next: CreateCandidatePayload = { ...prev };
                const mutableNext = next as unknown as Record<string, unknown>;
                const applied: Partial<CreateCandidatePayload> = {};
                const mutableApplied = applied as unknown as Record<string, unknown>;
                const previousAutofill = resumeAutofilledFieldsRef.current;

                for (const key of RESUME_AUTOFILL_SCALAR_KEYS) {
                    const incoming = result.fields[key];
                    const userEdited = resumeUserEditedFieldsRef.current.has(key);
                    const wasAutofilled = key in previousAutofill;

                    if (userEdited) continue;

                    if (!isBlankAutofillValue(incoming) && (wasAutofilled || isBlankAutofillValue(prev[key]))) {
                        mutableNext[key] = incoming;
                        mutableApplied[key] = incoming;
                    } else if (wasAutofilled) {
                        const baselineValue = resumeAutofillBaseForm[key];
                        mutableNext[key] = baselineValue;
                    }
                }

                for (const key of RESUME_AUTOFILL_ARRAY_KEYS) {
                    const incoming = normalizeAutofillArray(result.fields[key]);
                    const userEdited = resumeUserEditedFieldsRef.current.has(key);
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
                        const baselineValue = resumeAutofillBaseForm[key];
                        next[key] = Array.isArray(baselineValue)
                            ? ([...baselineValue] as CreateCandidatePayload[typeof key])
                            : ([] as CreateCandidatePayload[typeof key]);
                    }
                }

                if (next.primary_email && next.secondary_emails?.length) {
                    const primary = next.primary_email.trim().toLowerCase();
                    next.secondary_emails = next.secondary_emails
                        .map((email) => email.trim().toLowerCase())
                        .filter((email, index, arr) => email !== primary && arr.indexOf(email) === index);
                }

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
            flowDiagnosticsRef.current = {
                ...flowDiagnosticsRef.current,
                parse_failed: true,
            };
            setResumeAutofillError(getApiError(err) || 'Failed to parse resume. You can still fill the form manually.');
        } finally {
            // Always clear the spinner for this generation — do not gate on mountedRef
            // (Strict Mode remount leaves mountedRef false unless reset on mount).
            if (ownsParseGeneration()) {
                const parseFinished = Date.now();
                flowDiagnosticsRef.current = {
                    ...flowDiagnosticsRef.current,
                    parse_finished_at: new Date(parseFinished).toISOString(),
                    parse_duration_ms: parseFinished - parseStarted,
                };
                logFlowDiagnostics();
                setParsingResume(false);
            }
        }
    }, [logFlowDiagnostics, resumeAutofillBaseForm]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs = validateCandidateForm(form, secondaryEmailInput);
        if (Object.keys(errs).length) {
            setErrors(errs as Record<string, string>);
            return;
        }
        if (!bulkContext) {
            const incompleteJobRow = jobLinkRows.some((row) => row.leadId !== '' && row.jobId === '');
            if (incompleteJobRow) {
                setErrors({
                    job_description_ids: 'Select a job title for each company, or clear the company field.',
                });
                return;
            }
        }
        if (bulkContext) {
            const em = form.primary_email.trim().toLowerCase();
            if (em && bulkContext.priorVerifiedLowerEmails.includes(em)) {
                setErrors((p) => ({
                    ...p,
                    primary_email: 'This email is already used by another file in this import.',
                }));
                return;
            }
            setSubmitting(true);
            setErrors({});
            try {
                await bulkContext.onSaveAndNext({
                    form,
                    resumeFile: bulkContext.fixedResumeFile,
                    offerLetterFile,
                    ...(bulkContext.bulkJobLink && bulkLinkJobId !== ''
                        ? { jobDescriptionId: Number(bulkLinkJobId) }
                        : {}),
                });
            } catch (err) {
                const data = (err as { response?: { data?: unknown } })?.response?.data;
                const apiErrs: Record<string, string> = extractValidationFieldErrors(data);
                if (Object.keys(apiErrs).length === 0) {
                    apiErrs.general = getApiError(err) || 'Failed to save candidate.';
                }
                setErrors(apiErrs);
            } finally {
                setSubmitting(false);
            }
            return;
        }
        if (parsingResume) return;
        const isEdit = Boolean(initialData?.id);
        if (isEdit && detailLinksLoadState === 'error') {
            setErrors({
                job_description_ids: 'Could not load existing job links. Close and reopen this candidate, then try again.',
            });
            return;
        }
        setSubmitting(true);
        const shouldSyncJobLinks =
            !isEdit || (detailLinksLoadState === 'loaded' && jobLinksTouchedRef.current);
        const manualJobLink = buildJobLinkPayload(jobLinkRows, {
            isEdit,
            shouldSyncLinks: shouldSyncJobLinks,
        });
        const uploadStarted = Date.now();
        flowDiagnosticsRef.current = {
            ...flowDiagnosticsRef.current,
            upload_started_at: new Date(uploadStarted).toISOString(),
            upload_finished_at: undefined,
            upload_duration_ms: undefined,
            upload_failed: false,
        };
        try {
            const files =
                resumeFile || offerLetterFile
                    ? { resume: resumeFile || undefined, offer_letter: offerLetterFile || undefined }
                    : undefined;
            const documentClears =
                initialData && initialData.id
                    ? {
                          clearResume: stripExistingResume && !resumeFile,
                          clearOfferLetter: stripExistingOfferLetter && !offerLetterFile,
                      }
                    : undefined;
            if (initialData && initialData.id) {
                const updated = await candidateService.updateCandidate(
                    initialData.id,
                    { ...form, ...manualJobLink },
                    files,
                    documentClears,
                );
                onSuccess(updated as Candidate, true);
            } else if (createdCandidateRetryId) {
                const updated = await candidateService.updateCandidate(
                    createdCandidateRetryId,
                    { ...form, ...manualJobLink },
                    files,
                );
                setCreatedCandidateRetryId(null);
                onSuccess(updated as Candidate, false);
            } else {
                const created = await candidateService.createCandidate({ ...form, ...manualJobLink }, files);
                setCreatedCandidateRetryId(null);
                onSuccess(created as Candidate, false);
            }
            onClose();
        } catch (err) {
            const createdId = (err as CandidateCreateUploadError)?.createdCandidateId;
            if (createdId) {
                setCreatedCandidateRetryId(createdId);
            }
            flowDiagnosticsRef.current = {
                ...flowDiagnosticsRef.current,
                upload_failed: true,
            };
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const apiErrs: Record<string, string> = extractValidationFieldErrors(data);
            if (Object.keys(apiErrs).length === 0) {
                apiErrs.general = createdId
                    ? manualJobLink.candidate_job_links?.length
                        ? 'Candidate was saved, but linking to the selected job(s) failed. Fix the issue and save again.'
                        : 'Candidate was created, but document upload failed. Fix the issue and retry to update the same candidate.'
                    : getApiError(err) || 'Failed to save candidate.';
            }
            if (manualJobLink.candidate_job_links?.length && createdId && !apiErrs.candidate_job_links) {
                apiErrs.candidate_job_links =
                    apiErrs.general || 'Could not link to the selected job(s). Save again to retry.';
            }
            setErrors(apiErrs);
        } finally {
            const uploadFinished = Date.now();
            flowDiagnosticsRef.current = {
                ...flowDiagnosticsRef.current,
                upload_finished_at: new Date(uploadFinished).toISOString(),
                upload_duration_ms: uploadFinished - uploadStarted,
            };
            logFlowDiagnostics();
            setSubmitting(false);
        }
    };

    const showResumePreview = resumePreviewLoading || resumePreviewUrl !== null;
    const hasActiveSubmit = submitting;

    const blockImplicitSubmitOnEnter = (e: React.KeyboardEvent<HTMLFormElement>) => {
        if (e.key !== 'Enter') return;
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        if (target instanceof HTMLTextAreaElement) return;
        if (target instanceof HTMLButtonElement) return;
        if (target instanceof HTMLInputElement) {
            const type = target.type;
            if (type === 'submit' || type === 'button') return;
        }
        e.preventDefault();
    };

    return (
        <div
            className={cn(
                'fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm',
                showResumePreview ? 'p-1.5 sm:p-2 md:p-3' : 'p-4'
            )}
            onPointerDown={(e) => {
                backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
                if (e.target !== e.currentTarget || !backdropPointerDownRef.current) return;
                closeOrCancel();
            }}
        >
            <div
                className={cn(
                    'bg-white rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden',
                    showResumePreview
                        ? 'max-h-[min(96dvh,calc(100dvh-0.75rem))] h-[min(96dvh,calc(100dvh-0.75rem))] max-w-[calc(100vw-0.75rem)] sm:max-w-[calc(100vw-1rem)] rounded-xl md:rounded-2xl'
                        : 'max-w-2xl max-h-[92vh]'
                )}
                onClick={e => e.stopPropagation()}
            >
                <div
                    className={cn(
                        showResumePreview
                            ? 'grid flex-1 min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)_auto]'
                            : 'flex flex-1 min-h-0 flex-col'
                    )}
                >
                {/* Header */}
                <div
                    className={cn(
                        'relative shrink-0 border-b border-gray-100 px-6 pb-5 pt-5 sm:pt-6',
                        showResumePreview && 'col-span-full row-start-1 lg:col-span-2'
                    )}
                >
                    <button
                        type="button"
                        onClick={closeOrCancel}
                        disabled={hasActiveSubmit}
                        className="absolute right-4 top-4 rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:pointer-events-none disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2"
                        aria-label="Close"
                    >
                        <X className="h-5 w-5" />
                    </button>
                    <div className="flex flex-col gap-4 pr-10 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:pr-12">
                        <div className="min-w-0 flex-1">
                            <h2 className="text-lg font-bold tracking-tight text-gray-900">
                                {bulkContext
                                    ? 'Bulk import'
                                    : initialData
                                      ? 'Edit Candidate'
                                      : 'Add New Candidate'}
                            </h2>
                            <p className="mt-1 text-sm leading-relaxed text-gray-500">
                                {bulkContext
                                    ? `Review and edit each candidate before saving. ${bulkContext.indexLabel}`
                                    : initialData
                                      ? 'Update the candidate profile details'
                                      : 'Fill in the details to create a candidate profile'}
                            </p>
                            {!bulkContext && (
                                <div className="mt-3 space-y-1 border-t border-gray-100 pt-3">
                                    <p className="text-[11px] font-semibold text-gray-800">Company and job (optional)</p>
                                    <p className="text-[11px] text-gray-500">
                                        Link this candidate to one or more job postings when you save.
                                    </p>
                                    <MultiJobLinkSelectors
                                        rows={jobLinkRows}
                                        onChange={handleJobLinkRowsChange}
                                        jobs={linkableJobs}
                                        leads={linkableLeadOptions}
                                        coordinatorOptions={coordinatorOptions}
                                        coordinatorsLoading={coordinatorsLoading}
                                        jobsLoading={linkableJobsLoading}
                                        jobsError={linkableJobsError}
                                        disabled={submitting || parsingResume}
                                        error={errors.job_description_ids || errors.candidate_job_links || errors.general}
                                    />
                                    {!linkableJobsLoading &&
                                        linkableLeadOptions.length === 0 &&
                                        !linkableJobsError && (
                                        <p className="text-xs text-amber-700">
                                            No job postings yet — create a job under Jobs, then link it here.
                                        </p>
                                    )}
                                </div>
                            )}
                            {bulkContext?.bulkJobLink && (
                                <div className="mt-3 space-y-1 border-t border-gray-100 pt-3">
                                    <p className="text-[11px] font-semibold text-gray-800">Company and job (optional)</p>
                                    <p className="text-[11px] text-gray-500">
                                        Link this candidate to a job posting when you save.
                                    </p>
                                    <BulkJobLinkSelectors
                                        compact
                                        jobs={bulkContext.bulkJobLink.availableJobs}
                                        leadId={bulkLinkLeadId}
                                        jobDescriptionId={bulkLinkJobId}
                                        onLeadChange={setBulkLinkLeadId}
                                        onJobChange={setBulkLinkJobId}
                                        disabled={submitting || parsingResume}
                                    />
                                    {bulkContext.bulkJobLink.availableJobs.length === 0 && (
                                        <p className="text-xs text-amber-700">
                                            Loading jobs or none available — you can save without linking, or wait for the list to load.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                        <AddCandidateModalResumeCard
                            file={resumeFile}
                            resumeUploadLimits={resumeUploadLimits}
                            lockAttachment={Boolean(bulkContext)}
                            disabled={submitting}
                            onPreview={openResumePreview}
                            previewLoading={resumePreviewLoading}
                            onLockedRemove={bulkContext ? bulkContext.onSkip : undefined}
                            onRejectedFile={(message) => {
                                setErrors((p) => ({ ...p, resume: message }));
                            }}
                            onFileChange={(f) => {
                                if (bulkContext) return;
                                dismissResumePreview();
                                resumeParseGenerationRef.current += 1;
                                const generation = resumeParseGenerationRef.current;
                                resumeParseAbortRef.current?.abort();
                                resumeParseAbortRef.current = null;
                                setResumeFile(f);
                                if (f) setStripExistingResume(false);
                                if (!f) {
                                    setResumeInputKey((k) => k + 1);
                                    clearResumeAutofill();
                                    setParsingResume(false);
                                }
                                setResumeAutofillError(null);
                                if (f) setResumeAutofillInfo(null);
                                setErrors((p) => ({ ...p, resume: '' }));
                                if (f) {
                                    const controller = new AbortController();
                                    resumeParseAbortRef.current = controller;
                                    void applyResumeAutofill(f, generation, controller.signal);
                                }
                            }}
                            savedUrl={detailDocUrls.resume ?? initialData?.resume}
                            stripSaved={stripExistingResume}
                            onStripSaved={() => setStripExistingResume(true)}
                            onCancelStrip={() => setStripExistingResume(false)}
                            error={errors.resume}
                            inputKey={resumeInputKey}
                        />
                    </div>
                </div>

                {/* Body */}
                <form
                    id="add-candidate-form"
                    noValidate
                    onSubmit={handleSubmit}
                    onKeyDownCapture={blockImplicitSubmitOnEnter}
                    className={cn(
                        'min-h-0 space-y-6 overflow-y-auto px-6 py-5',
                        showResumePreview ? 'min-w-0 row-start-2 lg:col-start-1 lg:row-start-2' : 'flex-1'
                    )}
                >
                    {errors.general && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{errors.general}</div>}
                    {loadingDetail && <div role="status" className="p-3 bg-purple-50 border border-purple-100 rounded-lg text-sm text-purple-700">Loading full candidate details...</div>}
                    {parsingResume && (
                        <div
                            role="status"
                            aria-live="polite"
                            className="flex flex-col gap-2 p-3 bg-purple-50 border border-purple-100 rounded-lg text-sm text-purple-700 sm:flex-row sm:items-center sm:justify-between"
                        >
                            <span>Parsing resume and suggesting candidate details…</span>
                            <button
                                type="button"
                                onClick={cancelResumeParse}
                                className="shrink-0 self-start rounded-md border border-purple-200 bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 transition hover:bg-purple-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                            >
                                Stop parsing
                            </button>
                        </div>
                    )}
                    {!parsingResume && resumeAutofillInfo && <div role="status" className="p-3 bg-purple-50 border border-purple-100 rounded-lg text-sm text-purple-700">{resumeAutofillInfo}</div>}
                    {resumeAutofillError && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{resumeAutofillError}</div>}

                    {/* Identity */}
                    <div>
                        <SectionTitle title="Identity" />
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Full Name <span className="text-red-500">*</span></label>
                                    <input type="text" value={form.full_name} onChange={e => upd('full_name', e.target.value)} onBlur={() => blurValidate('full_name')} placeholder="e.g. Olivia Chen" className={errors.full_name ? IC_ERR : IC} />
                                    {errors.full_name && <p className="text-xs text-red-500 mt-0.5">{errors.full_name}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Email Address <span className="text-red-500">*</span></label>
                                    <input type="email" value={form.primary_email} onChange={e => upd('primary_email', e.target.value)} onBlur={() => blurValidate('primary_email')} placeholder="e.g. olivia@gmail.com" className={errors.primary_email ? IC_ERR : IC} />
                                    {errors.primary_email && <p className="text-xs text-red-500 mt-0.5">{errors.primary_email}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Phone</label>
                                <input type="tel" value={form.phone || ''} onChange={e => upd('phone', e.target.value)} onBlur={() => blurValidate('phone')} placeholder={PHONE_EXAMPLE_PLACEHOLDER} className={errors.phone ? IC_ERR : IC} />
                                {errors.phone && <p className="text-xs text-red-500 mt-0.5">{errors.phone}</p>}
                            </div>
                            <div>
                                <label className={LC}>Secondary Emails</label>
                                <div className="flex gap-2">
                                    <input
                                        type="email"
                                        value={secondaryEmailInput}
                                        onChange={e => {
                                            setSecondaryEmailInput(e.target.value);
                                            setErrors((p) => ({ ...p, secondary_email_input: '' }));
                                        }}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                addSecondaryEmail();
                                            }
                                        }}
                                        onBlur={() => blurValidate('secondary_email_input')}
                                        placeholder="e.g. altmail@gmail.com  (press Enter)"
                                        className={errors.secondary_email_input ? IC_ERR : IC}
                                    />
                                    <button type="button" onClick={addSecondaryEmail} className="px-3 py-2 bg-gray-600 text-white text-sm rounded-lg hover:bg-gray-700 transition shrink-0">Add</button>
                                </div>
                                {(errors.secondary_email_input || errors.secondary_emails) && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.secondary_email_input || errors.secondary_emails}</p>
                                )}
                                {(form.secondary_emails?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {form.secondary_emails!.map((email) => (
                                            <span key={email} className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-700 border border-gray-200 rounded-full text-xs font-medium">
                                                {email}
                                                <button type="button" onClick={() => upd('secondary_emails', form.secondary_emails?.filter(x => x !== email))}>
                                                    <X className="w-3 h-3" />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Professional */}
                    <div>
                        <SectionTitle title="Professional Details" />
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Title</label>
                                    <input type="text" value={form.current_title || ''} onChange={e => upd('current_title', e.target.value)} placeholder="e.g. Software Engineer" className={errors.current_title ? IC_ERR : IC} />
                                    {errors.current_title && <p className="text-xs text-red-500 mt-0.5">{errors.current_title}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Current Company</label>
                                    <input type="text" value={form.current_company || ''} onChange={e => upd('current_company', e.target.value)} placeholder="e.g. Google" className={errors.current_company ? IC_ERR : IC} />
                                    {errors.current_company && <p className="text-xs text-red-500 mt-0.5">{errors.current_company}</p>}
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Designation</label>
                                    <input type="text" value={form.current_designation || ''} onChange={e => upd('current_designation', e.target.value)} placeholder="e.g. Senior Engineer" className={errors.current_designation ? IC_ERR : IC} />
                                    {errors.current_designation && <p className="text-xs text-red-500 mt-0.5">{errors.current_designation}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Applying For</label>
                                    <input type="text" value={form.designation_applied_for || ''} onChange={e => upd('designation_applied_for', e.target.value)} placeholder="e.g. Backend Lead" className={errors.designation_applied_for ? IC_ERR : IC} />
                                    {errors.designation_applied_for && <p className="text-xs text-red-500 mt-0.5">{errors.designation_applied_for}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Industry designation</label>
                                <input type="text" value={form.industry_designation || ''} onChange={e => upd('industry_designation', e.target.value)} placeholder="e.g. Senior Software Engineer" className={errors.industry_designation ? IC_ERR : IC} />
                                {errors.industry_designation && <p className="text-xs text-red-500 mt-0.5">{errors.industry_designation}</p>}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Location</label>
                                    <input type="text" value={form.current_location || ''} onChange={e => upd('current_location', e.target.value)} placeholder="e.g. Mumbai, India" className={errors.current_location ? IC_ERR : IC} />
                                    {errors.current_location && <p className="text-xs text-red-500 mt-0.5">{errors.current_location}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Preferred Location</label>
                                    <input type="text" value={form.preferred_location || ''} onChange={e => upd('preferred_location', e.target.value)} placeholder="e.g. Bangalore" className={errors.preferred_location ? IC_ERR : IC} />
                                    {errors.preferred_location && <p className="text-xs text-red-500 mt-0.5">{errors.preferred_location}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Years of Experience</label>
                                <input type="number" min={0} step={0.5} value={form.years_of_experience ?? ''} onChange={e => upd('years_of_experience', e.target.value ? Number(e.target.value) : undefined)} onBlur={() => blurValidate('years_of_experience')} placeholder="e.g. 3.5" className={errors.years_of_experience ? IC_ERR : IC} />
                                {errors.years_of_experience && <p className="text-xs text-red-500 mt-0.5">{errors.years_of_experience}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Documents */}
                    <div>
                        <SectionTitle title="Documents" />
                        <div className="grid grid-cols-1 gap-4 max-w-md">
                            <CandidateDocumentSlot
                                label={
                                    <>
                                        <Upload className="w-3.5 h-3.5 text-purple-600" aria-hidden />
                                        Offer letter
                                    </>
                                }
                                file={offerLetterFile}
                                onFileChange={(f) => {
                                    setOfferLetterFile(f);
                                    if (f) setStripExistingOfferLetter(false);
                                    if (!f) setOfferLetterInputKey((k) => k + 1);
                                    setErrors((p) => ({ ...p, offer_letter: '' }));
                                }}
                                savedUrl={detailDocUrls.offer_letter ?? initialData?.offer_letter}
                                stripSaved={stripExistingOfferLetter}
                                onStripSaved={() => setStripExistingOfferLetter(true)}
                                error={errors.offer_letter}
                                inputKey={offerLetterInputKey}
                            />
                        </div>
                        {initialData && (
                            <p className="text-[11px] text-gray-500 mt-3">
                                Uploading a file replaces the existing document on save. Remove clears your selection or
                                marks a saved file for deletion when you save.
                            </p>
                        )}
                    </div>

                    {/* Compensation */}
                    <div>
                        <SectionTitle title="Compensation" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                                <label className={LC}>Current CTC (Annual)</label>
                                <input type="number" min={0} value={form.current_ctc ?? ''} onChange={e => upd('current_ctc', e.target.value ? Number(e.target.value) : undefined)} onBlur={() => blurValidate('current_ctc')} placeholder="e.g. 800000" className={errors.current_ctc ? IC_ERR : IC} />
                                {errors.current_ctc && <p className="text-xs text-red-500 mt-0.5">{errors.current_ctc}</p>}
                            </div>
                            <div>
                                <label className={LC}>Expected CTC (Annual)</label>
                                <input type="number" min={0} value={form.expected_ctc ?? ''} onChange={e => upd('expected_ctc', e.target.value ? Number(e.target.value) : undefined)} onBlur={() => blurValidate('expected_ctc')} placeholder="e.g. 1000000" className={errors.expected_ctc ? IC_ERR : IC} />
                                {errors.expected_ctc && <p className="text-xs text-red-500 mt-0.5">{errors.expected_ctc}</p>}
                            </div>
                            <div>
                                <label className={LC}>Notice Period</label>
                                <input type="text" value={form.notice_period || ''} onChange={e => upd('notice_period', e.target.value)} placeholder="e.g. 30 Days" className={errors.notice_period ? IC_ERR : IC} />
                                {errors.notice_period && <p className="text-xs text-red-500 mt-0.5">{errors.notice_period}</p>}
                            </div>
                            <div>
                                <label className={LC}>Expected joining</label>
                                <input
                                    type="date"
                                    value={form.expected_joining ? String(form.expected_joining).slice(0, 10) : ''}
                                    onChange={(e) => upd('expected_joining', e.target.value ? e.target.value : undefined)}
                                    onBlur={() => blurValidate('expected_joining')}
                                    className={errors.expected_joining ? IC_ERR : IC}
                                />
                                {errors.expected_joining && <p className="text-xs text-red-500 mt-0.5">{errors.expected_joining}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Online Profiles */}
                    <div>
                        <SectionTitle title="Online Profiles" />
                        <div className="space-y-3">
                            <div>
                                <label className={LC}>LinkedIn URL</label>
                                <input type="url" value={form.linkedin_url || ''} onChange={e => upd('linkedin_url', e.target.value)} onBlur={() => blurValidate('linkedin_url')} placeholder="https://linkedin.com/in/..." className={errors.linkedin_url ? IC_ERR : IC} />
                                {errors.linkedin_url && <p className="text-xs text-red-500 mt-0.5">{errors.linkedin_url}</p>}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>GitHub URL</label>
                                    <input type="url" value={form.github_url || ''} onChange={e => upd('github_url', e.target.value)} onBlur={() => blurValidate('github_url')} placeholder="https://github.com/..." className={errors.github_url ? IC_ERR : IC} />
                                    {errors.github_url && <p className="text-xs text-red-500 mt-0.5">{errors.github_url}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Portfolio URL</label>
                                    <input type="url" value={form.portfolio_url || ''} onChange={e => upd('portfolio_url', e.target.value)} onBlur={() => blurValidate('portfolio_url')} placeholder="https://portfolio.com" className={errors.portfolio_url ? IC_ERR : IC} />
                                    {errors.portfolio_url && <p className="text-xs text-red-500 mt-0.5">{errors.portfolio_url}</p>}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Status & Source */}
                    <div>
                        <SectionTitle title="Status & Source" />
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={LC}>Status</label>
                                <select value={form.status} onChange={e => upd('status', e.target.value)} className={errors.status ? IC_ERR : IC}>
                                    {CANDIDATE_STATUS_OPTIONS.map((s) => (
                                    <option key={s.value} value={s.value}>
                                        {s.label}
                                    </option>
                                ))}
                                </select>
                                {errors.status && <p className="text-xs text-red-500 mt-0.5">{errors.status}</p>}
                            </div>
                            <div>
                                <label className={LC}>Source</label>
                                <select value={form.source} onChange={e => upd('source', e.target.value)} className={errors.source ? IC_ERR : IC}>
                                    {SOURCE_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                                {errors.source && <p className="text-xs text-red-500 mt-0.5">{errors.source}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Skills & Tags */}
                    <div>
                        <SectionTitle title="Skills & Tags" />
                        <div className="space-y-3">
                            <div>
                                <label className={LC}>Skills</label>
                                <div className="flex gap-2">
                                    <input type="text" value={skillInput} onChange={e => setSkillInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} placeholder="e.g. Python  (press Enter)" className={IC} />
                                    <button type="button" onClick={addSkill} className="px-3 py-2 bg-purple-600 text-white text-sm rounded-lg hover:bg-purple-700 transition shrink-0">Add</button>
                                </div>
                                {(form.skills?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {form.skills!.map(s => (
                                            <span key={s} className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-full text-xs font-medium">
                                                {s}
                                                <button type="button" onClick={() => upd('skills', form.skills?.filter(x => x !== s))}><X className="w-3 h-3" /></button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div>
                                <label className={LC}>Tags</label>
                                <div className="flex gap-2">
                                    <input type="text" value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} placeholder="e.g. Urgent  (press Enter)" className={IC} />
                                    <button type="button" onClick={addTag} className="px-3 py-2 bg-gray-600 text-white text-sm rounded-lg hover:bg-gray-700 transition shrink-0">Add</button>
                                </div>
                                {(form.tags?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {form.tags!.map(t => (
                                            <span key={t} className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-700 border border-gray-200 rounded-full text-xs font-medium">
                                                {t}
                                                <button type="button" onClick={() => upd('tags', form.tags?.filter(x => x !== t))}><X className="w-3 h-3" /></button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </form>

                {showResumePreview && (
                    <div
                        className="col-span-full row-start-3 flex min-h-[min(44vh,420px)] min-w-0 w-full flex-1 shrink-0 flex-col border-t border-slate-200 lg:col-span-1 lg:row-span-2 lg:row-start-2 lg:col-start-2 lg:min-h-0 lg:border-t-0 lg:border-l lg:border-slate-200"
                        role="region"
                        aria-label="Resume preview"
                    >
                        <div className="relative flex min-h-0 flex-1 flex-col bg-slate-900/90 p-1.5 sm:p-2 lg:rounded-br-2xl">
                            <div className="group absolute right-1.5 top-1.5 z-20 flex items-start justify-end p-2 sm:right-2 sm:top-2">
                                <div
                                    className={cn(
                                        'flex gap-0.5 rounded-lg border border-white/10 bg-black/45 p-0.5 shadow-sm backdrop-blur-sm',
                                        'pointer-events-auto transition-opacity duration-200',
                                        'opacity-0 group-hover:opacity-100 focus-within:opacity-100',
                                        '[@media(hover:none)]:opacity-100'
                                    )}
                                >
                                    <button
                                        type="button"
                                        onClick={openResumeInNewTabFallback}
                                        className="rounded-md p-2 text-white/95 transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                                        title="Open in new tab"
                                        aria-label="Open resume in new tab"
                                    >
                                        <ExternalLink className="h-4 w-4" aria-hidden />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={dismissResumePreview}
                                        className="rounded-md p-2 text-white/95 transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                                        aria-label="Close preview"
                                        title="Close preview"
                                    >
                                        <X className="h-4 w-4" aria-hidden />
                                    </button>
                                </div>
                            </div>
                            {resumePreviewLoading && (
                                <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/60">
                                    <Loader2 className="h-9 w-9 animate-spin text-white" aria-hidden />
                                </div>
                            )}
                            {resumePreviewUrl && (
                                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-white shadow-md ring-1 ring-white/10">
                                    <iframe
                                        src={pdfPreviewIframeSrc(
                                            resumePreviewUrl,
                                            resumeFile,
                                            detailDocUrls.resume ?? initialData?.resume,
                                        )}
                                        title="Resume preview document"
                                        className="h-full min-h-[min(52dvh,560px)] w-full flex-1 border-0 bg-white lg:min-h-0"
                                        sandbox={resumePreviewSandboxed ? '' : undefined}
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* Footer */}
                <div
                    className={cn(
                        'flex shrink-0 flex-wrap gap-2 border-t border-gray-100 bg-white px-6 py-4 rounded-b-2xl',
                        showResumePreview &&
                            'min-w-0 col-span-full row-start-4 lg:col-span-1 lg:col-start-1 lg:row-start-3 lg:rounded-none lg:rounded-bl-2xl'
                    )}
                >
                    {bulkContext ? (
                        <>
                            <button
                                type="button"
                                onClick={closeOrCancel}
                                disabled={hasActiveSubmit}
                                className="min-w-[5rem] flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            {bulkContext.showBack && (
                            <button
                                type="button"
                                onClick={bulkContext.onBack}
                                disabled={submitting}
                                className="min-w-[5rem] flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                            >
                                <ChevronLeft className="h-4 w-4" />
                                Back
                            </button>
                            )}
                            <button
                                type="button"
                                onClick={bulkContext.onSkip}
                                disabled={submitting}
                                className="min-w-[5rem] flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-600 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                            >
                                Skip
                            </button>
                            <button
                                type="submit"
                                form="add-candidate-form"
                                disabled={submitting || parsingResume}
                                className="min-w-[6rem] flex-[1.2] py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition disabled:opacity-60"
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Saving…
                                    </>
                                ) : bulkContext.isLast ? (
                                    <>
                                        <Upload className="w-4 h-4" />
                                        Finish
                                    </>
                                ) : (
                                    <>Save &amp; Next</>
                                )}
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={closeOrCancel}
                                disabled={hasActiveSubmit}
                                className="flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="add-candidate-form"
                                disabled={submitting || loadingDetail || parsingResume}
                                className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition disabled:opacity-60"
                            >
                                {submitting ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                                    </>
                                ) : parsingResume ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" /> Parsing resume…
                                    </>
                                ) : loadingDetail ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" /> Loading...
                                    </>
                                ) : initialData ? (
                                    <>
                                        <FileEdit className="w-4 h-4" /> Save Changes
                                    </>
                                ) : (
                                    <>
                                        <Plus className="w-4 h-4" /> Add Candidate
                                    </>
                                )}
                            </button>
                        </>
                    )}
                </div>
                </div>
            </div>
        </div>
    );
}
