import { apiClient } from '@/services/apiClient';
import { resolveApiBaseUrl } from '@/services/apiBaseUrl';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export interface JobLead {
    id: number;
    first_name?: string;
    last_name?: string;
    email?: string;
    company_name?: string;
}

export interface Job {
    id: number;
    lead_id?: number;
    lead?: JobLead;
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
    tags?: string[];
    mandatory_skills?: string[];
    optional_skills?: string[];
    key_responsibilities?: string[];
    created_at?: string;
    updated_at?: string;
}

export interface JobsListResponse {
    count: number;
    next: string | null;
    previous: string | null;
    results: Job[];
}

export interface JobsStatsResponse {
    companies: number;
    open_positions: number;
    total_applicants: number;
    total_jobs: number;
}

export interface JobsListParams {
    search?: string;
    lead_id?: number;
    job_type?: string;
    job_location?: string;
    status?: string;
    page?: number;
    size?: number;
    ordering?: string;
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

/** One page is enough for bulk-import linking; avoids multi-request timeouts on slow servers. */
const LINKING_JOBS_MAX_PAGES = 1;
const LINKING_JOBS_PAGE_SIZE = 100;
const LINKING_REQUEST_TIMEOUT_MS = 60_000;

export const jobsService = {
    async getJobs(params?: JobsListParams, config?: { signal?: AbortSignal; timeout?: number }) {
        const response = await apiClient.get(API_ROUTES.jobs.list, {
            params,
            signal: config?.signal,
            timeout: config?.timeout,
        });
        return unwrapApiResponse<JobsListResponse>(response.data);
    },

    /**
     * Job postings for link selectors (bulk import fallback).
     * Single page with extended timeout to reduce server timeouts.
     */
    async listForLinking(config?: { signal?: AbortSignal }): Promise<Job[]> {
        const startedAt = Date.now();
        const baseUrl = resolveApiBaseUrl();
        // #region agent log
        fetch('http://127.0.0.1:7715/ingest/614c2e2e-a341-4a35-b735-2c8959b66e78',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'3f9085'},body:JSON.stringify({sessionId:'3f9085',runId:'pre-fix',hypothesisId:'H1-H2',location:'jobsService.ts:listForLinking:start',message:'listForLinking started',data:{baseUrl,maxPages:LINKING_JOBS_MAX_PAGES,pageSize:LINKING_JOBS_PAGE_SIZE},timestamp:Date.now()})}).catch(()=>{});
        // #endregion
        const aggregated: Job[] = [];
        try {
            for (let page = 1; page <= LINKING_JOBS_MAX_PAGES; page += 1) {
                const pageStarted = Date.now();
                const res = await this.getJobs(
                    { page, size: LINKING_JOBS_PAGE_SIZE },
                    { signal: config?.signal, timeout: LINKING_REQUEST_TIMEOUT_MS },
                );
                const batch = res.results ?? [];
                aggregated.push(...batch);
                // #region agent log
                fetch('http://127.0.0.1:7715/ingest/614c2e2e-a341-4a35-b735-2c8959b66e78',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'3f9085'},body:JSON.stringify({sessionId:'3f9085',runId:'pre-fix',hypothesisId:'H1',location:'jobsService.ts:listForLinking:page',message:'listForLinking page ok',data:{page,batchSize:batch.length,durationMs:Date.now()-pageStarted,hasNext:Boolean(res.next)},timestamp:Date.now()})}).catch(()=>{});
                // #endregion
                if (!res.next || batch.length === 0) break;
            }
            // #region agent log
            fetch('http://127.0.0.1:7715/ingest/614c2e2e-a341-4a35-b735-2c8959b66e78',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'3f9085'},body:JSON.stringify({sessionId:'3f9085',runId:'pre-fix',hypothesisId:'H1',location:'jobsService.ts:listForLinking:done',message:'listForLinking finished',data:{totalJobs:aggregated.length,durationMs:Date.now()-startedAt},timestamp:Date.now()})}).catch(()=>{});
            // #endregion
            return aggregated;
        } catch (err) {
            const e = err as { code?: string; message?: string };
            // #region agent log
            fetch('http://127.0.0.1:7715/ingest/614c2e2e-a341-4a35-b735-2c8959b66e78',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'3f9085'},body:JSON.stringify({sessionId:'3f9085',runId:'pre-fix',hypothesisId:'H1-H2-H5',location:'jobsService.ts:listForLinking:error',message:'listForLinking failed',data:{baseUrl,code:e?.code,errorMessage:e?.message,durationMs:Date.now()-startedAt},timestamp:Date.now()})}).catch(()=>{});
            // #endregion
            throw err;
        }
    },

    async getStats() {
        const response = await apiClient.get(API_ROUTES.jobs.stats);
        return unwrapApiResponse<JobsStatsResponse>(response.data);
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
        const response = await apiClient.post(API_ROUTES.jobs.bestMatchCounts, { job_ids: unique });
        return unwrapApiResponse<BestMatchCountsResponse>(response.data);
    },
};

export interface CreateJobPayload {
    lead: number;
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
}
