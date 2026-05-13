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

export const jobsService = {
    async getJobs(params?: JobsListParams) {
        const response = await apiClient.get(API_ROUTES.jobs.list, { params });
        return unwrapApiResponse<JobsListResponse>(response.data);
    },

    async getStats() {
        const response = await apiClient.get(API_ROUTES.jobs.stats);
        return unwrapApiResponse<JobsStatsResponse>(response.data);
    },

    async getJob(id: string | number) {
        const response = await apiClient.get(API_ROUTES.jobs.detail(id));
        return unwrapApiResponse<Job>(response.data);
    },

    async createJob(data: CreateJobPayload) {
        const response = await apiClient.post(API_ROUTES.jobs.list, data);
        return unwrapApiResponse<Job>(response.data);
    },

    async updateJob(id: string | number, data: Partial<CreateJobPayload>) {
        await apiClient.patch(API_ROUTES.jobs.detail(id), data);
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
}
