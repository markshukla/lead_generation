export const API_ROUTES = {
    auth: {
        login: '/auth/login/',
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
    },
    notes: {
        list: '/notes/notes/',
        detail: (id: string | number) => `/notes/notes/${id}/`,
    },
    jobs: {
        list: '/jobs/job-descriptions/',
        detail: (id: string | number) => `/jobs/job-descriptions/${id}/`,
        stats: '/jobs/job-descriptions/stats/',
        bestMatchCounts: '/jobs/job-descriptions/best-match-counts/',
    },
} as const;
