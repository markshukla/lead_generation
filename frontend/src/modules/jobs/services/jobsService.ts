import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export interface JobLead {
    id: number;
    first_name?: string;
    last_name?: string;
    email?: string;
    company_name?: string;
}

export interface JobArchivedBy {
    id: number;
    email?: string;
    first_name?: string;
    last_name?: string;
}

export interface JobOwner {
    id: number;
    email?: string;
    first_name?: string;
    last_name?: string;
}

export interface Job {
    id: number;
    lead_id?: number;
    lead?: JobLead;
    owner?: JobOwner | null;
    client_job_id?: number;
    client_job_designation?: string;
    industry_designation?: string;
    salary_min?: number;
    salary_max?: number;
    salary_currency?: string;
    experience_min?: number;
    experience_max?: number;
    job_location?: string;
    job_type?: string;
    status?: string;
    jd_description?: string | null;
    /** Set on list responses; use jd_file API when true and jd_description is omitted. */
    has_jd_file?: boolean;
    tags?: string[];
    mandatory_skills?: string[];
    optional_skills?: string[];
    key_responsibilities?: string[];
    job_refer_links?: string[];
    activity_timeline?: string[];
    next_actions?: string[];
    is_archived?: boolean;
    archived_at?: string | null;
    archived_by?: JobArchivedBy | null;
    created_at?: string;
    updated_at?: string;
    last_activity_at?: string;
}

export interface JobCompanyGroup {
    company_name: string;
    job_count: number;
    last_activity_at?: string;
    jobs: Job[];
}

export interface JobsListResponse {
    count: number;
    next: string | null;
    previous: string | null;
    results: Job[];
}

export interface JobsCompanyGroupedListResponse {
    count: number;
    next: string | null;
    previous: string | null;
    results: JobCompanyGroup[];
}

export interface JobsStatsResponse {
    companies: number;
    open_positions: number;
    total_applicants: number;
    total_jobs: number;
}

export interface JobsLocationOptionsResponse {
    locations: string[];
}

export interface JobsListParams {
    search?: string;
    lead_id?: number;
    job_type?: string;
    job_location?: string;
    status?: string;
    /** Filter jobs by internal owner (recruiter). */
    owner_id?: number;
    /** Include archived jobs alongside active (default list excludes archived). */
    show_archived?: boolean;
    /** Return only archived jobs — used for the “Show archived” jobs view. */
    archived_only?: boolean;
    /** Return only soft-deleted jobs — used for the “Show deleted” recycle bin view. */
    deleted_only?: boolean;
    page?: number;
    size?: number;
    ordering?: string;
    /** Paginate by company; each result includes all matching jobs for that company. */
    list_group_by?: 'company';
}

export type JobsListResult = Job | JobCompanyGroup;

function isJobCompanyGroup(row: JobsListResult): row is JobCompanyGroup {
    return typeof row === 'object' && row !== null && 'jobs' in row && Array.isArray((row as JobCompanyGroup).jobs);
}

export interface BestMatchCountsResponse {
    counts: Record<string, number>;
    meta?: Record<
        string,
        {
            applied: string[];
            note?: string;
        }
    >;
}

export interface JobDescriptionAutofillResult {
    fields: Partial<CreateJobPayload>;
    warnings: string[];
    confidence: number;
    source?: {
        rules?: boolean;
        ai?: boolean;
    };
}

export type JobWritablePayload = CreateJobPayload & {
    jd_description?: File | null;
};

function buildJobFormData(data: Partial<JobWritablePayload>): FormData {
    const fd = new FormData();
    for (const [key, value] of Object.entries(data)) {
        if (value === undefined) continue;
        if (value === null) {
            // Multipart cannot encode null; empty string is coerced to null for client_job_id on the API.
            if (key === 'client_job_id') {
                fd.append(key, '');
            }
            continue;
        }
        if (typeof value === 'number' && Number.isNaN(value)) continue;
        if (value instanceof File) {
            fd.append(key, value);
            continue;
        }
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

/** One page is enough for bulk-import linking; modal loads more pages for multi-company pickers. */
const LINKING_JOBS_MAX_PAGES = 10;
const LINKING_JOBS_PAGE_SIZE = 100;
const LINKING_REQUEST_TIMEOUT_MS = 60_000;

export const jobsService = {
    async getJobs(params?: JobsListParams, config?: { signal?: AbortSignal; timeout?: number }) {
        const { list_group_by: _groupBy, ...flatParams } = params ?? {};
        const response = await apiClient.get(API_ROUTES.jobs.list, {
            params: flatParams,
            signal: config?.signal,
            timeout: config?.timeout,
        });
        return unwrapApiResponse<JobsListResponse>(response.data);
    },


    async getJobsGroupedByCompany(
        params?: JobsListParams,
        config?: { signal?: AbortSignal; timeout?: number },
    ) {
        const response = await apiClient.get(API_ROUTES.jobs.list, {
            params: { ...params, list_group_by: 'company' as const },
            signal: config?.signal,
            timeout: config?.timeout,
        });
        return unwrapApiResponse<JobsCompanyGroupedListResponse>(response.data);
    },

    /** True when list API returned company groups (`list_group_by=company`). */
    isJobCompanyGroup,

    /**
     * Job postings for link selectors (bulk import fallback).
     * Single page with extended timeout to reduce server timeouts.
     */
    async listForLinking(config?: { signal?: AbortSignal }): Promise<Job[]> {
        const aggregated: Job[] = [];
        for (let page = 1; page <= LINKING_JOBS_MAX_PAGES; page += 1) {
            const res = await this.getJobs(
                { page, size: LINKING_JOBS_PAGE_SIZE, status: 'open' },
                { signal: config?.signal, timeout: LINKING_REQUEST_TIMEOUT_MS },
            );
            const batch = res.results ?? [];
            aggregated.push(...batch);
            if (!res.next || batch.length === 0) break;
        }
        return aggregated;
    },

    async getStats(options?: { includeApplicants?: boolean }) {
        const includeApplicants = options?.includeApplicants !== false;
        const response = await apiClient.get(API_ROUTES.jobs.stats, {
            params: { include_applicants: includeApplicants ? '1' : '0' },
        });
        return unwrapApiResponse<JobsStatsResponse>(response.data);
    },

    async getLocationOptions(params?: Omit<JobsListParams, 'page' | 'size' | 'job_location' | 'ordering'>) {
        const response = await apiClient.get(API_ROUTES.jobs.locationOptions, { params });
        return unwrapApiResponse<JobsLocationOptionsResponse>(response.data);
    },

    async getJob(id: string | number) {
        const response = await apiClient.get(API_ROUTES.jobs.detail(id));
        return unwrapApiResponse<Job>(response.data);
    },

    async parseJobDescription(file: File, config?: { signal?: AbortSignal }): Promise<JobDescriptionAutofillResult> {
        const fd = new FormData();
        fd.append('jd_description', file);
        const response = await apiClient.post(API_ROUTES.jobs.parseJd, fd, {
            signal: config?.signal,
        });
        const data = unwrapApiResponse<{
            fields?: Partial<CreateJobPayload>;
            warnings?: string[];
            confidence?: number;
            source?: JobDescriptionAutofillResult['source'];
        }>(response.data);
        return {
            fields: data.fields ?? {},
            warnings: Array.isArray(data.warnings) ? data.warnings : [],
            confidence: typeof data.confidence === 'number' ? data.confidence : 0,
            source: data.source,
        };
    },

    async parseJobDescriptionText(
        jdText: string,
        config?: { signal?: AbortSignal },
    ): Promise<JobDescriptionAutofillResult> {
        const response = await apiClient.post(
            API_ROUTES.jobs.parseJdText,
            { jd_text: jdText },
            {
                signal: config?.signal,
                headers: { 'Content-Type': 'application/json' },
            },
        );
        const data = unwrapApiResponse<{
            fields?: Partial<CreateJobPayload>;
            warnings?: string[];
            confidence?: number;
            source?: JobDescriptionAutofillResult['source'];
        }>(response.data);
        return {
            fields: data.fields ?? {},
            warnings: Array.isArray(data.warnings) ? data.warnings : [],
            confidence: typeof data.confidence === 'number' ? data.confidence : 0,
            source: data.source,
        };
    },

    async createJob(data: JobWritablePayload) {
        const hasFile = data.jd_description instanceof File;
        const response = await apiClient.post(API_ROUTES.jobs.list, hasFile ? buildJobFormData(data) : data);
        return unwrapApiResponse<Job>(response.data);
    },

    async updateJob(id: string | number, data: Partial<JobWritablePayload>) {
        const hasFile = data.jd_description instanceof File;
        await apiClient.patch(API_ROUTES.jobs.detail(id), hasFile ? buildJobFormData(data) : data);
        return this.getJob(id);
    },

    async bestMatchCounts(jobIds: number[]) {
        const unique = [...new Set(jobIds.filter((id) => Number.isFinite(id) && id > 0))];
        if (unique.length === 0) {
            return { counts: {} as Record<string, number>, meta: {} as BestMatchCountsResponse['meta'] };
        }
        const CHUNK_SIZE = 35;
        const counts: Record<string, number> = {};
        const meta: BestMatchCountsResponse['meta'] = {};
        for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
            const chunk = unique.slice(i, i + CHUNK_SIZE);
            const response = await apiClient.post(API_ROUTES.jobs.bestMatchCounts, { job_ids: chunk });
            const body = unwrapApiResponse<BestMatchCountsResponse>(response.data);
            Object.assign(counts, body.counts ?? {});
            if (body.meta) Object.assign(meta, body.meta);
        }
        return { counts, meta };
    },

    async archiveJob(id: string | number) {
        const response = await apiClient.post(API_ROUTES.jobs.archive(id));
        return unwrapApiResponse<Job>(response.data);
    },

    async restoreJob(id: string | number) {
        const response = await apiClient.post(API_ROUTES.jobs.restore(id));
        return unwrapApiResponse<Job>(response.data);
    },

    async restoreDeletedJob(id: string | number) {
        const response = await apiClient.post(API_ROUTES.jobs.restoreDeleted(id));
        return unwrapApiResponse<Job>(response.data);
    },

    async deleteJob(id: string | number): Promise<void> {
        const response = await apiClient.delete(API_ROUTES.jobs.detail(id));
        unwrapApiResponse<null>(response.data);
    },

    async removeFromShortlist(jobId: string | number, candidateId: number) {
        const response = await apiClient.post(API_ROUTES.jobs.removeFromShortlist(jobId), {
            candidate_id: candidateId,
        });
        return unwrapApiResponse<{
            candidate_id: number;
            job_id: number;
            previous_status?: string;
            candidate_status?: string;
            removed_from_shortlist: boolean;
        }>(response.data);
    },
};

export interface CreateJobPayload {
    lead: number;
    owner_id?: number;
    client_job_id?: number | null;
    client_job_designation?: string;
    industry_designation?: string;
    salary_min?: number;
    salary_max?: number;
    salary_currency?: string;
    experience_min?: number;
    experience_max?: number;
    job_location?: string;
    job_type?: string;
    status?: string;
    tags?: string[];
    mandatory_skills?: string[];
    optional_skills?: string[];
    key_responsibilities?: string[];
    job_refer_links?: string[];
    activity_timeline?: string[];
    next_actions?: string[];
}
