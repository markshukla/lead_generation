import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse, getApiError } from '@/lib/apiUtils';
import type { JobOwner } from '@/modules/jobs/services/jobsService';

/** Resume parse + server-side text sync (PDF extract, optional Gemini) can exceed the default 30s API timeout. */
const CANDIDATE_RESUME_PARSE_TIMEOUT_MS = 90_000;
const CANDIDATE_MULTIPART_WRITE_TIMEOUT_MS = 120_000;

/** Only these keys may be sent as form/JSON fields. Excludes file URLs (`resume` / `offer_letter`) so multipart PATCH does not send strings where DRF expects files. */
const CANDIDATE_WRITABLE_KEYS: (keyof CreateCandidatePayload)[] = [
    'full_name',
    'primary_email',
    'secondary_emails',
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
    'expected_joining',
    'notice_period',
    'linkedin_url',
    'github_url',
    'portfolio_url',
    'status',
    'source',
    'skills',
    'tags',
    'bulk_import_state',
    'job_description_id',
    'job_description_ids',
    'candidate_job_links',
    'shortlist_job_id',
    'pipeline_job_id',
];

function pickCandidatePayload(data: Partial<CreateCandidatePayload>): Partial<CreateCandidatePayload> {
    const out: Partial<CreateCandidatePayload> = {};
    for (const key of CANDIDATE_WRITABLE_KEYS) {
        if (key === 'job_description_ids' || key === 'job_description_id' || key === 'candidate_job_links') continue;
        const value = data[key];
        if (value === undefined || value === null) continue;
        if (typeof value === 'number' && Number.isNaN(value)) continue;
        if (key === 'skills' || key === 'tags') {
            /* Omit empty arrays so PATCH does not wipe server lists when the form was not hydrated from API */
            if (Array.isArray(value) && value.length > 0) {
                (out as Record<string, unknown>)[key] = value;
            }
            continue;
        }
        if (key === 'expected_joining') {
            if (value === undefined) continue;
            (out as Record<string, unknown>)[key] =
                value === '' || value === null ? null : value;
            continue;
        }
        (out as Record<string, unknown>)[key] = value;
    }
    return out;
}

/** Job links are synced in a separate JSON PATCH so multipart resume uploads stay reliable. */
function extractJobDescriptionIds(data: Partial<CreateCandidatePayload>): number[] | undefined {
    if (!('job_description_ids' in data)) return undefined;
    const raw = data.job_description_ids;
    if (!Array.isArray(raw)) return [];
    return raw.filter((id): id is number => typeof id === 'number' && Number.isFinite(id));
}

function extractCandidateJobLinks(
    data: Partial<CreateCandidatePayload>,
): CandidateJobLinkWrite[] | undefined {
    if (!('candidate_job_links' in data)) return undefined;
    const raw = data.candidate_job_links;
    if (!Array.isArray(raw)) return [];
    return raw;
}

async function syncCandidateJobLinks(
    id: number | string,
    payload: { jobIds?: number[]; jobLinks?: CandidateJobLinkWrite[] },
): Promise<void> {
    try {
        const body =
            payload.jobLinks !== undefined
                ? { candidate_job_links: payload.jobLinks }
                : { job_description_ids: payload.jobIds ?? [] };
        await apiClient.patch(API_ROUTES.candidates.detail(id), body);
    } catch (err) {
        const message = getApiError(err) || 'Failed to link candidate to selected jobs.';
        const linkError = new Error(message) as CandidateCreateUploadError;
        linkError.createdCandidateId = id;
        throw linkError;
    }
}

function normalizeCandidate(candidate: Candidate, fallbackId?: number | string): Candidate {
    return {
        ...candidate,
        id: candidate.id ?? fallbackId ?? '',
        job_applied_for: candidate.job_applied_for ?? candidate.designation_applied_for,
        date_applied: candidate.date_applied ?? candidate.created_at,
        linkedin_profile: candidate.linkedin_profile ?? candidate.linkedin_url,
    };
}

function buildCandidateFormData(payload: Partial<CreateCandidatePayload>): FormData {
    const fd = new FormData();
    for (const [key, value] of Object.entries(payload)) {
        if (value === undefined) continue;
        if (value === null) {
            if (key === 'expected_joining') {
                fd.append(key, '');
            }
            continue;
        }
        if (typeof value === 'number' && Number.isNaN(value)) continue;
        if (Array.isArray(value)) {
            for (const item of value) {
                fd.append(key, String(item));
            }
            continue;
        }
        fd.append(key, String(value));
    }
    return fd;
}

function appendCandidateFiles(fd: FormData, files: CandidateDocumentFiles): void {
    if (files.resume) fd.append('resume', files.resume);
    if (files.offer_letter) fd.append('offer_letter', files.offer_letter);
}

async function patchCandidateWithFiles(
    path: string,
    payload: Partial<CreateCandidatePayload>,
    files: CandidateDocumentFiles,
): Promise<Candidate> {
    const fd = buildCandidateFormData(payload);
    appendCandidateFiles(fd, files);
    const response = await apiClient.patch(path, fd, {
        timeout: CANDIDATE_MULTIPART_WRITE_TIMEOUT_MS,
    });
    return normalizeCandidate(unwrapApiResponse<Candidate>(response.data));
}

export interface Candidate {
    id: number | string;
    full_name: string;
    primary_email?: string;
    secondary_emails?: string[];
    phone?: string;
    current_title?: string;
    current_company?: string;
    current_location?: string;
    preferred_location?: string;
    current_designation?: string;
    designation_applied_for?: string;
    industry_designation?: string;
    status: string;
    source?: string;
    years_of_experience?: number;
    job_applied_for?: string;   // mapped from designation_applied_for
    date_applied?: string;      // mapped from created_at
    linkedin_profile?: string;  // mapped from linkedin_url
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    current_ctc?: number;
    expected_ctc?: number;
    expected_salary?: number | string;
    notice_period?: string;
    /** ISO date (YYYY-MM-DD) from API */
    expected_joining?: string | null;
    expected_joining_date?: string | null;
    /** Bulk import lifecycle; distinct from pipeline `status` */
    bulk_import_state?: string;
    skills?: string[];
    tags?: string[];
    interviews_count?: number;
    interview_schedule?: string;
    created_at?: string;
    updated_at?: string;
    /** File URL from detail API (relative or absolute); omitted on list — use `resolveCandidateResumeDocumentLinks()`. */
    resume?: string | null;
    offer_letter?: string | null;
    has_resume?: boolean;
    has_offer_letter?: boolean;
    linked_job_postings?: LinkedJobPosting[];
    /** Job-specific ATS score when listing with `best_match_job`. */
    job_ats_score?: number | string | null;
    /** Job-specific ATS breakdown when listing with `best_match_job`. */
    job_ats_feedback?: CandidateJobAtsFeedback | null;
    /** Job-scoped coordinator when listing with `best_match_job`. */
    candidate_coordinator?: JobOwner | null;
    /** Persisted report overview (generated server-side). */
    short_summary?: string | null;
}

export type CandidateAtsProfile = {
    score?: number;
    feedback?: Record<string, string>;
    version?: string;
    calculated_at?: string;
};

export type AtsAdjustmentDetails = {
    baseScore?: number | string;
    finalScore?: number | string;
    targetScore?: number | string;
    adjustment?: number | string;
    gapPenalty?: number | string;
    keywordPenalty?: number | string;
    gaps?: string[];
    missingKeywords?: string[];
    penalties?: {
        gaps?: number | string;
        keywords?: number | string;
        improvements?: number | string;
        total?: number | string;
    };
    counts?: {
        actionableGapCount?: number;
        actionableGapWeight?: number;
        missingKeywordCount?: number;
        improvementCount?: number;
    };
};

export type CandidateJobAtsFeedback = {
    code?: string;
    error?: string;
    title?: string;
    message?: string;
    matchReason?: string;
    suggested_fix?: string[];
    details?: Record<string, unknown>;
    candidate_id?: number;
    job_id?: number;
    score?: number | string;
    subScores?: Record<string, number | string>;
    adjustment_details?: AtsAdjustmentDetails;
    gaps?: string[];
    missingKeywords?: string[];
    raw_score?: number | string;
    normalized_score?: number | string;
    total_score?: string;
    scoring_version?: string;
    mandatory_skills?: string;
    optional_skills?: string;
    experience?: string;
    salary?: string;
    location?: string;
    notice_period?: string;
    [key: string]: unknown;
};

export type LinkedJobPosting = {
    job_description_id: number;
    lead_id: number;
    company_name?: string;
    job_title?: string;
    status?: string;
    is_archived?: boolean;
    is_linkable?: boolean;
    candidate_coordinator_id?: number | null;
    candidate_coordinator?: JobOwner | null;
};

export type CandidateJobLinkWrite = {
    job_description_id: number;
    candidate_coordinator_id?: number | null;
};

export type ReassignCandidateCoordinatorPayload = {
    job_description_id: number;
    candidate_coordinator_id: number | null;
};

export type ReassignCandidateCoordinatorResult = {
    job_description_id: number;
    candidate_coordinator_id: number | null;
    candidate_coordinator: JobOwner | null;
};

/** Paginated list or plain array from list endpoint */
export type CandidatesListPayload =
    | Candidate[]
    | { count?: number; results?: Candidate[]; next?: string | null; previous?: string | null };

/** Query params for GET list / export (omit empty values). */
export type CandidateListQueryParams = {
    page?: number;
    /** Broad OR search (name, email, phone, company, designations, skills) */
    search?: string;
    status?: string;
    full_name?: string;
    designation?: string;
    skill?: string;
    notice_period?: string;
    years_exp_min?: string | number;
    years_exp_max?: string | number;
    current_ctc_min?: string | number;
    current_ctc_max?: string | number;
    expected_ctc_min?: string | number;
    expected_ctc_max?: string | number;
    expected_joining_from?: string;
    expected_joining_to?: string;
    /** Resolved server-side from job title/designation + experience (best match pipeline). */
    best_match_job?: number;
    ordering?: string;
};

function serializeCandidateListParams(params?: Partial<CandidateListQueryParams>): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    const flat = params ?? {};
    for (const [key, raw] of Object.entries(flat)) {
        if (raw === undefined || raw === null) continue;
        if (typeof raw === 'string' && raw.trim() === '') continue;
        out[key] = raw;
    }
    return out;
}

export interface CreateCandidatePayload {
    // Identity
    full_name: string;
    primary_email: string;
    secondary_emails?: string[];
    phone?: string;
    // Professional
    current_location?: string;
    preferred_location?: string;
    current_title?: string;
    current_company?: string;
    current_designation?: string;
    designation_applied_for?: string;
    industry_designation?: string;
    years_of_experience?: number;
    // Compensation
    current_ctc?: number;
    expected_ctc?: number;
    notice_period?: string;
    /** ISO date YYYY-MM-DD; send null to clear */
    expected_joining?: string | null;
    // Online Profiles
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    // Taxonomy
    status?: string;
    source?: string;
    /** `na` | `draft` | `completed` — bulk import lifecycle */
    bulk_import_state?: 'na' | 'draft' | 'completed';
    skills?: string[];
    tags?: string[];
    /** When create/update succeeds, server creates CandidateJobCorelation (write-only API field). */
    job_description_id?: number;
    /** Link candidate to multiple job postings on save (write-only). */
    job_description_ids?: number[];
    /** Structured job links with optional per-row coordinator (write-only). */
    candidate_job_links?: CandidateJobLinkWrite[];
    /** When setting status to shortlisted, restore shortlist for this job (write-only). */
    shortlist_job_id?: number;
    /** Job-scoped UI context; bumps that job's updated_at on successful field/status change (write-only). */
    pipeline_job_id?: number;
}

export type CandidateDocumentFiles = {
    resume?: File | null;
    offer_letter?: File | null;
};

export type CandidateDocumentClears = {
    clearResume?: boolean;
    clearOfferLetter?: boolean;
};

type ResumeAutofillSource = {
    rules?: boolean;
    ai?: boolean;
    ai_attempted?: boolean;
    llm_configured?: boolean;
    cv_verified?: boolean;
};

export type ResumeAutofillFieldMeta = {
    value: unknown;
    source: string;
    confidence: number;
};

export type ResumeAutofillLlmError = {
    code: string;
    title: string;
    message: string;
    detail?: string;
};

export type ResumeAutofillDiagnostics = {
    parse_strength?: 'weak' | 'strong';
    weak_reason?: string | null;
    weak_reason_label?: string | null;
    llm?: {
        configured?: boolean;
        attempted?: boolean;
        succeeded?: boolean;
        provider?: string | null;
        skip_reason?: string | null;
        error?: ResumeAutofillLlmError | null;
    };
    extracted_by_rules?: string[];
    missing_critical_fields?: string[];
    confidence_breakdown?: Record<string, number>;
    confidence_percent?: number;
    summary?: string;
    user_message?: string;
};

export type ResumeAutofillResult = {
    fields: Partial<CreateCandidatePayload>;
    warnings: string[];
    confidence?: number;
    field_metadata?: Partial<Record<string, ResumeAutofillFieldMeta>>;
    diagnostics?: ResumeAutofillDiagnostics;
    source?: ResumeAutofillSource;
};

type ResumeAutofillApiFields = Partial<CreateCandidatePayload> & {
    industry?: string;
};

export type CandidateCreateUploadError = unknown & {
    createdCandidateId?: number | string;
};

function normalizeResumeAutofillFields(fields: ResumeAutofillApiFields | undefined): Partial<CreateCandidatePayload> {
    if (!fields) return {};
    const normalized: Partial<CreateCandidatePayload> = { ...fields };
    if (!normalized.industry_designation && typeof fields.industry === 'string' && fields.industry.trim()) {
        normalized.industry_designation = fields.industry.trim();
    }
    return normalized;
}

/** Raw row from `POST /candidates/candidates/bulk-parse-resume/`. */
export type BulkParseResumeResultRow =
    | {
          index: number;
          file_name: string;
          ok: true;
          fields: ResumeAutofillApiFields;
          warnings: string[];
          confidence?: number;
          field_metadata?: Partial<Record<string, ResumeAutofillFieldMeta>>;
          diagnostics?: ResumeAutofillDiagnostics;
          source?: ResumeAutofillSource;
      }
    | {
          index: number;
          file_name: string;
          ok: false;
          error: { code: string; message: string };
      };

/**
 * Map single parse or bulk `ok: true` row into the shape used by Add Candidate / merge autofill.
 * Keeps one normalization path for `parse-resume` and `bulk-parse-resume` responses.
 */
export function resumeAutofillResultFromApiPayload(data: {
    fields?: ResumeAutofillApiFields;
    warnings?: string[];
    confidence?: number;
    field_metadata?: Partial<Record<string, ResumeAutofillFieldMeta>>;
    diagnostics?: ResumeAutofillDiagnostics;
    source?: ResumeAutofillSource;
}): ResumeAutofillResult {
    return {
        fields: normalizeResumeAutofillFields(data.fields),
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
        confidence: typeof data.confidence === 'number' ? data.confidence : undefined,
        field_metadata: data.field_metadata,
        diagnostics: data.diagnostics,
        source: data.source,
    };
}

export const candidateService = {
    async getCandidates(params?: Partial<CandidateListQueryParams>, config?: { signal?: AbortSignal }) {
        const response = await apiClient.get(API_ROUTES.candidates.list, {
            params: serializeCandidateListParams(params),
            signal: config?.signal,
        });
        return unwrapApiResponse<CandidatesListPayload>(response.data);
    },

    async getCandidateSuggestions(
        field: 'full_name' | 'designation' | 'skill' | 'notice_period',
        q: string,
        config?: { signal?: AbortSignal; limit?: number },
    ) {
        const trimmed = q.trim();
        if (trimmed.length < 2) return [] as string[];
        const response = await apiClient.get(API_ROUTES.candidates.bestMatch, {
            params: { field, q: trimmed, limit: config?.limit ?? 10 },
            signal: config?.signal,
        });
        const data = unwrapApiResponse<{ suggestions: string[] }>(response.data);
        return Array.isArray(data.suggestions) ? data.suggestions : [];
    },

    async exportCandidatesCsvBlob(params?: Partial<CandidateListQueryParams>): Promise<Blob> {
        const response = await apiClient.get(API_ROUTES.candidates.export, {
            params: serializeCandidateListParams(params),
            responseType: 'blob',
        });
        return response.data as Blob;
    },

    async getCandidate(id: number | string) {
        const response = await apiClient.get(API_ROUTES.candidates.detail(id));
        return normalizeCandidate(unwrapApiResponse<Candidate>(response.data), id);
    },

    async parseResume(file: File, config?: { signal?: AbortSignal }): Promise<ResumeAutofillResult> {
        const fd = new FormData();
        fd.append('resume', file);
        const response = await apiClient.post(API_ROUTES.candidates.parseResume, fd, {
            signal: config?.signal,
            timeout: CANDIDATE_RESUME_PARSE_TIMEOUT_MS,
        });
        const data = unwrapApiResponse<{
            fields?: ResumeAutofillApiFields;
            warnings?: string[];
            confidence?: number;
            field_metadata?: Partial<Record<string, ResumeAutofillFieldMeta>>;
            diagnostics?: ResumeAutofillDiagnostics;
            source?: ResumeAutofillSource;
        }>(response.data);
        return resumeAutofillResultFromApiPayload(data);
    },

    /**
     * One request, same pipeline as N×parse-resume. Field name `resumes` repeated (backend `getlist`).
     */
    async parseResumesBulk(
        files: File[],
        config?: { signal?: AbortSignal },
    ): Promise<BulkParseResumeResultRow[]> {
        const fd = new FormData();
        for (const f of files) {
            fd.append('resumes', f);
        }
        const response = await apiClient.post(API_ROUTES.candidates.parseResumesBulk, fd, {
            signal: config?.signal,
            timeout: CANDIDATE_RESUME_PARSE_TIMEOUT_MS,
        });
        const envelope = unwrapApiResponse<{ results?: BulkParseResumeResultRow[] }>(response.data);
        const raw = Array.isArray(envelope.results) ? envelope.results : [];
        return [...raw].sort((a, b) => a.index - b.index);
    },

    async createCandidate(data: CreateCandidatePayload, files?: CandidateDocumentFiles) {
        const jobIds = extractJobDescriptionIds(data);
        const jobLinks = extractCandidateJobLinks(data);
        const payload = pickCandidatePayload(data) as CreateCandidatePayload;
        const hasUpload = Boolean(files?.resume || files?.offer_letter);

        if (!hasUpload) {
            const body: Record<string, unknown> = { ...payload };
            if (jobLinks !== undefined) {
                body.candidate_job_links = jobLinks;
            } else if (jobIds !== undefined) {
                body.job_description_ids = jobIds;
            }
            const response = await apiClient.post(API_ROUTES.candidates.list, body);
            const created = normalizeCandidate(unwrapApiResponse<Candidate>(response.data));
            if ((jobLinks !== undefined && jobLinks.length > 0) || (jobIds !== undefined && jobIds.length > 0)) {
                return candidateService.getCandidate(created.id);
            }
            return created;
        }

        const fd = buildCandidateFormData(payload);
        appendCandidateFiles(fd, files!);
        const response = await apiClient.post(API_ROUTES.candidates.list, fd, {
            timeout: CANDIDATE_MULTIPART_WRITE_TIMEOUT_MS,
        });
        const created = normalizeCandidate(unwrapApiResponse<Candidate>(response.data));

        if (jobLinks !== undefined) {
            await syncCandidateJobLinks(created.id, { jobLinks });
            return candidateService.getCandidate(created.id);
        }
        if (jobIds !== undefined && jobIds.length > 0) {
            await syncCandidateJobLinks(created.id, { jobIds });
            return candidateService.getCandidate(created.id);
        }
        return created;
    },

    async updateCandidate(
        id: number | string,
        data: Partial<CreateCandidatePayload>,
        files?: CandidateDocumentFiles,
        clears?: CandidateDocumentClears,
    ) {
        const jobIds = extractJobDescriptionIds(data);
        const jobLinks = extractCandidateJobLinks(data);
        const payload = pickCandidatePayload(data);
        const url = API_ROUTES.candidates.detail(id);
        const hasUpload = Boolean(files?.resume || files?.offer_letter);
        const clearResume = Boolean(clears?.clearResume && !files?.resume);
        const clearOfferLetter = Boolean(clears?.clearOfferLetter && !files?.offer_letter);

        let updated: Candidate;
        if (hasUpload) {
            if (clearResume || clearOfferLetter) {
                const clearBody: Record<string, null> = {};
                if (clearResume) clearBody.resume = null;
                if (clearOfferLetter) clearBody.offer_letter = null;
                await apiClient.patch(url, clearBody);
            }
            updated = await patchCandidateWithFiles(url, payload, files!);
            if (jobLinks !== undefined) {
                await syncCandidateJobLinks(id, { jobLinks });
                return candidateService.getCandidate(id);
            }
            if (jobIds !== undefined) {
                await syncCandidateJobLinks(id, { jobIds });
                return candidateService.getCandidate(id);
            }
            return updated;
        }

        const jsonBody: Record<string, unknown> = { ...payload };
        if (clearResume) jsonBody.resume = null;
        if (clearOfferLetter) jsonBody.offer_letter = null;
        if (jobLinks !== undefined) {
            jsonBody.candidate_job_links = jobLinks;
        } else if (jobIds !== undefined) {
            jsonBody.job_description_ids = jobIds;
        }

        const response = await apiClient.patch(url, jsonBody);
        updated = normalizeCandidate(unwrapApiResponse<Candidate>(response.data), id);
        if (jobLinks !== undefined || jobIds !== undefined) {
            return candidateService.getCandidate(id);
        }
        return updated;
    },

    async deleteCandidate(id: number | string) {
        await apiClient.delete(API_ROUTES.candidates.detail(id));
    },

    /**
     * Complete resume bulk upload: mark bulk-import draft rows as completed.
     * Idempotent for ids already marked completed.
     */
    async resumeBulkUpload(candidateIds: number[]) {
        const response = await apiClient.post(API_ROUTES.candidates.resumeBulkUpload, {
            candidate_ids: candidateIds,
        });
        return unwrapApiResponse<{ updated: number }>(response.data);
    },

    async downloadResumes(candidateIds: number[]): Promise<Blob> {
        try {
            const response = await apiClient.post(
                API_ROUTES.candidates.resumeDownload,
                { candidate_ids: candidateIds },
                { responseType: 'blob' },
            );
            return response.data as Blob;
        } catch (error) {
            const response = (error as { response?: { data?: unknown; status?: number } }).response;
            if (response?.data instanceof Blob && response.data.type.includes('application/json')) {
                const data = JSON.parse(await response.data.text()) as unknown;
                throw {
                    ...(typeof error === 'object' && error !== null ? error : {}),
                    response: { ...response, data },
                };
            }
            throw error;
        }
    },

    async reassignCandidateCoordinator(
        id: number | string,
        payload: ReassignCandidateCoordinatorPayload,
    ): Promise<ReassignCandidateCoordinatorResult> {
        const response = await apiClient.post(API_ROUTES.candidates.reassignCoordinator(id), payload);
        return unwrapApiResponse<ReassignCandidateCoordinatorResult>(response.data);
    },
};
