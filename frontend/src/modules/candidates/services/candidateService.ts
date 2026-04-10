import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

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
    'notes',
];

function pickCandidatePayload(data: Partial<CreateCandidatePayload>): Partial<CreateCandidatePayload> {
    const out: Partial<CreateCandidatePayload> = {};
    for (const key of CANDIDATE_WRITABLE_KEYS) {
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

function buildApiUrl(path: string): string {
    const base = String(apiClient.defaults.baseURL || '').replace(/\/$/, '');
    const suffix = path.startsWith('/') ? path : `/${path}`;
    return `${base}${suffix}`;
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

async function uploadCandidateFiles(path: string, files: CandidateDocumentFiles): Promise<Candidate> {
    const fd = new FormData();
    if (files.resume) fd.append('resume', files.resume);
    if (files.offer_letter) fd.append('offer_letter', files.offer_letter);

    const headers = new Headers();
    if (typeof window !== 'undefined') {
        const token = window.localStorage.getItem('token');
        const companyId = window.localStorage.getItem('company_id');
        if (token) headers.set('Authorization', `Bearer ${token}`);
        if (companyId) headers.set('X-Company-Id', companyId);
    }

    const res = await fetch(buildApiUrl(path), {
        method: 'PATCH',
        headers,
        body: fd,
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
        throw { response: { data } };
    }
    return normalizeCandidate(unwrapApiResponse<Candidate>(data));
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
    notice_period?: string;
    /** ISO date (YYYY-MM-DD) from API */
    expected_joining?: string | null;
    skills?: string[];
    tags?: string[];
    notes?: string;
    interviews_count?: number;
    interview_schedule?: string;
    created_at?: string;
    /** File URL from detail API (relative or absolute) */
    resume?: string | null;
    offer_letter?: string | null;
}

/** Paginated list or plain array from list endpoint */
export type CandidatesListPayload =
    | Candidate[]
    | { count?: number; results?: Candidate[]; next?: string | null; previous?: string | null };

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
    skills?: string[];
    tags?: string[];
    notes?: string;
}

export type CandidateDocumentFiles = {
    resume?: File | null;
    offer_letter?: File | null;
};

export type CandidateDocumentClears = {
    clearResume?: boolean;
    clearOfferLetter?: boolean;
};

export const candidateService = {
    async getCandidates(params?: Record<string, unknown>) {
        const response = await apiClient.get(API_ROUTES.candidates.list, { params });
        return unwrapApiResponse<CandidatesListPayload>(response.data);
    },

    async getCandidate(id: number | string) {
        const response = await apiClient.get(API_ROUTES.candidates.detail(id));
        return normalizeCandidate(unwrapApiResponse<Candidate>(response.data), id);
    },

    async createCandidate(data: CreateCandidatePayload, files?: CandidateDocumentFiles) {
        const payload = pickCandidatePayload(data) as CreateCandidatePayload;
        const response = await apiClient.post(API_ROUTES.candidates.list, payload);
        const created = normalizeCandidate(unwrapApiResponse<Candidate>(response.data));

        const hasUpload = Boolean(files?.resume || files?.offer_letter);
        if (!hasUpload) {
            if (created.id) return this.getCandidate(created.id);
            return created;
        }

        return uploadCandidateFiles(API_ROUTES.candidates.detail(created.id), files!);
    },

    async updateCandidate(
        id: number | string,
        data: Partial<CreateCandidatePayload>,
        files?: CandidateDocumentFiles,
        clears?: CandidateDocumentClears,
    ) {
        const payload = pickCandidatePayload(data);
        const jsonBody: Record<string, unknown> = { ...payload };
        if (clears?.clearResume && !files?.resume) jsonBody.resume = null;
        if (clears?.clearOfferLetter && !files?.offer_letter) jsonBody.offer_letter = null;

        const url = API_ROUTES.candidates.detail(id);
        await apiClient.patch(url, jsonBody);

        const hasUpload = Boolean(files?.resume || files?.offer_letter);
        if (!hasUpload) return this.getCandidate(id);

        await uploadCandidateFiles(url, files!);
        return this.getCandidate(id);
    },

    async deleteCandidate(id: number | string) {
        await apiClient.delete(API_ROUTES.candidates.detail(id));
    },
};
