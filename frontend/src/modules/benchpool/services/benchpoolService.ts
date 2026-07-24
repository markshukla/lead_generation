import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export type BenchPoolUser = {
    id: number;
    first_name?: string;
    last_name?: string;
    email?: string;
};

export interface BenchPoolCandidate {
    id: number | string;
    full_name: string;
    primary_email?: string;
    secondary_emails?: string[];
    phone?: string;
    current_title?: string;
    current_company?: string;
    current_designation?: string;
    designation_applied_for?: string;
    industry_designation?: string;
    current_location?: string;
    preferred_location?: string;
    status: string;
    source?: string;
    user?: BenchPoolUser | null;
    years_of_experience?: number | string | null;
    skills?: string[];
    tags?: string[];
    notice_period?: string;
    current_ctc?: number | string | null;
    expected_ctc?: number | string | null;
    expected_joining?: string | null;
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    linkedin_raw_data_id?: number | null;
    resume?: string | null;
    offer_letter?: string | null;
    bulk_import_state?: string;
    additional_information?: Record<string, unknown>;
    is_active?: boolean;
    created_at?: string;
    updated_at?: string;
}

export type BenchPoolListPayload =
    | BenchPoolCandidate[]
    | {
          count?: number;
          results?: BenchPoolCandidate[];
          next?: string | null;
          previous?: string | null;
      };

export type BenchPoolListQueryParams = {
    page?: number;
    search?: string;
    status?: string;
    source?: string;
    skill?: string;
    ordering?: string;
};

export type BenchPoolWritablePayload = {
    full_name?: string;
    primary_email?: string;
    secondary_emails?: string[];
    phone?: string;
    current_location?: string;
    preferred_location?: string;
    current_title?: string;
    current_company?: string;
    current_designation?: string;
    designation_applied_for?: string;
    industry_designation?: string;
    linkedin_url?: string;
    github_url?: string;
    portfolio_url?: string;
    status?: string;
    source?: string;
    skills?: string[];
    tags?: string[];
    notice_period?: string;
    expected_ctc?: number;
    current_ctc?: number;
    expected_joining?: string | null;
    years_of_experience?: number;
    bulk_import_state?: string;
    additional_information?: Record<string, unknown>;
};

export type BenchPoolDocumentFiles = {
    resume?: File | null;
    offer_letter?: File | null;
};

export type BenchPoolDocumentClears = {
    clearResume?: boolean;
    clearOfferLetter?: boolean;
};

const WRITABLE_KEYS: (keyof BenchPoolWritablePayload)[] = [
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
    'linkedin_url',
    'github_url',
    'portfolio_url',
    'status',
    'source',
    'skills',
    'tags',
    'notice_period',
    'expected_ctc',
    'current_ctc',
    'expected_joining',
    'years_of_experience',
    'bulk_import_state',
    'additional_information',
];

function serializeListParams(params?: Partial<BenchPoolListQueryParams>): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    for (const [key, raw] of Object.entries(params ?? {})) {
        if (raw === undefined || raw === null) continue;
        if (typeof raw === 'string' && raw.trim() === '') continue;
        out[key] = raw;
    }
    return out;
}

function pickPayload(data: Partial<BenchPoolWritablePayload>): Partial<BenchPoolWritablePayload> {
    const out: Partial<BenchPoolWritablePayload> = {};
    for (const key of WRITABLE_KEYS) {
        const value = data[key];
        if (value === undefined || value === null) continue;
        if (typeof value === 'number' && Number.isNaN(value)) continue;
        if ((key === 'skills' || key === 'tags' || key === 'secondary_emails') && Array.isArray(value) && value.length === 0) {
            continue;
        }
        if (key === 'expected_joining') {
            out.expected_joining = value === '' ? null : (value as string | null);
            continue;
        }
        (out as Record<string, unknown>)[key] = value;
    }
    return out;
}

function buildFormData(payload: Partial<BenchPoolWritablePayload>): FormData {
    const fd = new FormData();
    for (const [key, value] of Object.entries(payload)) {
        if (value === undefined) continue;
        if (value === null) {
            if (key === 'expected_joining') fd.append(key, '');
            continue;
        }
        if (typeof value === 'number' && Number.isNaN(value)) continue;
        if (key === 'additional_information' && typeof value === 'object') {
            fd.append(key, JSON.stringify(value));
            continue;
        }
        if (Array.isArray(value)) {
            for (const item of value) fd.append(key, String(item));
            continue;
        }
        fd.append(key, String(value));
    }
    return fd;
}

function appendFiles(fd: FormData, files: BenchPoolDocumentFiles): void {
    if (files.resume) fd.append('resume', files.resume);
    if (files.offer_letter) fd.append('offer_letter', files.offer_letter);
}

function normalizeCandidate(candidate: BenchPoolCandidate, fallbackId?: number | string): BenchPoolCandidate {
    return { ...candidate, id: candidate.id ?? fallbackId ?? '' };
}

async function patchWithFiles(
    path: string,
    payload: Partial<BenchPoolWritablePayload>,
    files: BenchPoolDocumentFiles,
): Promise<BenchPoolCandidate> {
    const fd = buildFormData(payload);
    appendFiles(fd, files);
    const response = await apiClient.patch(path, fd);
    return normalizeCandidate(unwrapApiResponse<BenchPoolCandidate>(response.data));
}

export const benchpoolService = {
    async getCandidates(params?: Partial<BenchPoolListQueryParams>, config?: { signal?: AbortSignal }) {
        const response = await apiClient.get(API_ROUTES.benchpool.list, {
            params: serializeListParams(params),
            signal: config?.signal,
        });
        return unwrapApiResponse<BenchPoolListPayload>(response.data);
    },

    async getCandidate(id: number | string) {
        const response = await apiClient.get(API_ROUTES.benchpool.detail(id));
        return normalizeCandidate(unwrapApiResponse<BenchPoolCandidate>(response.data), id);
    },

    async createCandidate(
        data: BenchPoolWritablePayload,
        files?: BenchPoolDocumentFiles,
    ): Promise<BenchPoolCandidate> {
        const payload = pickPayload(data);
        const hasUpload = Boolean(files?.resume || files?.offer_letter);
        if (hasUpload) {
            const fd = buildFormData(payload as Partial<BenchPoolWritablePayload>);
            appendFiles(fd, files!);
            const response = await apiClient.post(API_ROUTES.benchpool.list, fd);
            const created = normalizeCandidate(unwrapApiResponse<BenchPoolCandidate>(response.data));
            return benchpoolService.getCandidate(created.id);
        }
        const response = await apiClient.post(API_ROUTES.benchpool.list, payload);
        const created = normalizeCandidate(unwrapApiResponse<BenchPoolCandidate>(response.data));
        return benchpoolService.getCandidate(created.id);
    },

    async updateCandidate(
        id: number | string,
        data: Partial<BenchPoolWritablePayload>,
        files?: BenchPoolDocumentFiles,
        clears?: BenchPoolDocumentClears,
    ): Promise<BenchPoolCandidate> {
        const payload = pickPayload(data);
        const url = API_ROUTES.benchpool.detail(id);
        const hasUpload = Boolean(files?.resume || files?.offer_letter);
        const clearResume = Boolean(clears?.clearResume && !files?.resume);
        const clearOfferLetter = Boolean(clears?.clearOfferLetter && !files?.offer_letter);

        if (hasUpload) {
            if (clearResume || clearOfferLetter) {
                const clearBody: Record<string, null> = {};
                if (clearResume) clearBody.resume = null;
                if (clearOfferLetter) clearBody.offer_letter = null;
                await apiClient.patch(url, clearBody);
            }
            await patchWithFiles(url, payload, files!);
            return benchpoolService.getCandidate(id);
        }

        const jsonBody: Record<string, unknown> = { ...payload };
        if (clearResume) jsonBody.resume = null;
        if (clearOfferLetter) jsonBody.offer_letter = null;
        await apiClient.patch(url, jsonBody);
        return benchpoolService.getCandidate(id);
    },

    async deleteCandidate(id: number | string) {
        await apiClient.delete(API_ROUTES.benchpool.detail(id));
    },

    async deleteResume(id: number | string): Promise<BenchPoolCandidate> {
        const response = await apiClient.delete(API_ROUTES.benchpool.resumeDelete(id));
        return normalizeCandidate(unwrapApiResponse<BenchPoolCandidate>(response.data), id);
    },

    resumeFileUrl(id: number | string): string {
        return API_ROUTES.benchpool.resumeFile(id);
    },

    async downloadResumes(candidateIds: number[]): Promise<Blob> {
        try {
            const response = await apiClient.post(
                API_ROUTES.benchpool.resumeDownload,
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
};
