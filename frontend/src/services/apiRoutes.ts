export const API_ROUTES = {
    config: {
        public: '/config/public/',
    },
    auth: {
        login: '/auth/login/',
        tokenRefresh: '/auth/token/refresh/',
        logout: '/auth/logout/',
        googleSSO: '/auth/login/google/',
        profile: '/auth/profile/',
        register: '/auth/register/',
        otp: {
            email: '/auth/otp/email/',
            phone: '/auth/otp/phone/',
            verify: '/auth/otp/verify/',
            resendEmail: '/auth/otp/resend/email/',
            resendPhone: '/auth/otp/resend/phone/',
        },
        passwordReset: {
            sendOtp: '/auth/password-reset/send-otp/',
            verifyOtp: '/auth/password-reset/verify-otp/',
            reset: '/auth/password-reset/reset/',
        },
    },
    leads: {
        list: '/leads/',
        detail: (id: string | number) => `/leads/${id}/`,
        export: '/leads/export/',
    },
    candidates: {
        list: '/candidates/candidates/',
        detail: (id: string | number) => `/candidates/candidates/${id}/`,
        /** GET ?field=&q= — autocomplete for filter facets (autosuggest endpoint). */
        bestMatch: '/candidates/candidates/best-match/',
        export: '/candidates/candidates/export/',
        parseResume: '/candidates/candidates/parse-resume/',
        /** Multipart: repeat `resumes` for each file (aligns with backend BulkResumeParseUploadSerializer). */
        parseResumesBulk: '/candidates/candidates/bulk-parse-resume/',
        /** POST JSON: { candidate_ids: number[] } — complete resume bulk upload (draft → completed). */
        resumeBulkUpload: '/candidates/candidates/resume-bulk-upload/',
        resumeDownload: '/candidates/candidates/resumes/download/',
        emails: (id: string | number) => `/candidates/candidates/${id}/emails/`,
        emailThreads: (id: string | number) => `/candidates/candidates/${id}/email-threads/`,
        sendEmail: (id: string | number) => `/candidates/candidates/${id}/send-email/`,
    },
    companies: {
        members: '/companies/members/',
    },
    emails: {
        threadMessages: (threadId: string | number) => `/emails/threads/${threadId}/messages/`,
        threadReply: (threadId: string | number) => `/emails/threads/${threadId}/reply/`,
    },
    notes: {
        list: '/notes/notes/',
        detail: (id: string | number) => `/notes/notes/${id}/`,
    },
    jobs: {
        list: '/jobs/job-descriptions/',
        detail: (id: string | number) => `/jobs/job-descriptions/${id}/`,
        archive: (id: string | number) => `/jobs/job-descriptions/${id}/archive/`,
        restore: (id: string | number) => `/jobs/job-descriptions/${id}/restore/`,
        removeFromShortlist: (id: string | number) => `/jobs/job-descriptions/${id}/remove-from-shortlist/`,
        /** GET — stream JD with Content-Disposition: inline (use for preview; avoids raw S3 in iframe). */
        jdFile: (id: string | number) => `/jobs/job-descriptions/${id}/jd-file/`,
        stats: '/jobs/job-descriptions/stats/',
        bestMatchCounts: '/jobs/job-descriptions/best-match-counts/',
        parseJd: '/jobs/job-descriptions/parse-jd/',
        parseJdText: '/jobs/job-descriptions/parse-jd-text/',
        /** GET — job-scoped screening overview (candidates + Q&A) served by the interviews app. */
        screeningOverview: (id: string | number) => `/interviews/jobs/${id}/screening-overview/`,
    },
    interviews: {
        qna: '/interviews/qna/',
        qnaDetail: (id: string | number) => `/interviews/qna/${id}/`,
        stageChoices: '/interviews/stage-choices/',
    },
} as const;
