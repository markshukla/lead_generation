export type JobsListPageConfig = {
    pageTitle: string;
    pageSubtitle: string;
    showShortlisted: boolean;
};

export const JOBS_PAGE_CONFIG: JobsListPageConfig = {
    pageTitle: 'ATS Hiring Workspace - Jobs Management',
    pageSubtitle: 'Manage job postings and candidate pipelines',
    showShortlisted: true,
};

export const JOB_BENCHPOOL_PAGE_CONFIG: JobsListPageConfig = {
    pageTitle: 'Job Benchpool',
    pageSubtitle: 'Manage job postings and candidate pipelines',
    showShortlisted: false,
};
