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
        ssoHandoff: '/auth/sso/handoff/',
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
    /** Backend resource is `/leads/`; product UI calls these Clients. */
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
        /** GET — stream resume with Content-Disposition: inline (authenticated preview pipeline). */
        resumeFile: (id: string | number) => `/candidates/candidates/${id}/resume-file/`,
        emails: (id: string | number) => `/candidates/candidates/${id}/emails/`,
        emailThreads: (id: string | number) => `/candidates/candidates/${id}/email-threads/`,
        sendEmail: (id: string | number) => `/candidates/candidates/${id}/send-email/`,
        reassignCoordinator: (id: string | number) => `/candidates/candidates/${id}/reassign-coordinator/`,
    },
    companies: {
        members: '/companies/members/',
    },
    emails: {
        threadMessages: (threadId: string | number) => `/emails/threads/${threadId}/messages/`,
        threadReply: (threadId: string | number) => `/emails/threads/${threadId}/reply/`,
        bulkEmailConfig: '/emails/bulk-email/config/',
        bulkEmailPreview: '/emails/bulk-email/preview/',
        bulkEmailSend: '/emails/bulk-email/send/',
        bulkEmailBatch: (id: string | number) => `/emails/bulk-email/batches/${id}/`,
        bulkEmailBatchCancel: (id: string | number) => `/emails/bulk-email/batches/${id}/cancel/`,
        bulkEmailBatchRetry: (id: string | number) => `/emails/bulk-email/batches/${id}/retry/`,
        bulkEmailAttachmentUpload: '/emails/bulk-email/attachments/',
        bulkEmailAttachmentDelete: (id: string | number) => `/emails/bulk-email/attachments/${id}/`,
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
        restoreDeleted: (id: string | number) => `/jobs/job-descriptions/${id}/restore-deleted/`,
        removeFromShortlist: (id: string | number) => `/jobs/job-descriptions/${id}/remove-from-shortlist/`,
        /** GET — stream JD with Content-Disposition: inline (use for preview; avoids raw S3 in iframe). */
        jdFile: (id: string | number) => `/jobs/job-descriptions/${id}/jd-file/`,
        stats: '/jobs/job-descriptions/stats/',
        locationOptions: '/jobs/job-descriptions/location-options/',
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
        /** GET all rounds / PUT one round of a job's default screening questions. */
        defaultQuestions: (jobId: string | number) => `/interviews/jobs/${jobId}/default-questions/`,
    },
    benchpool: {
        list: '/benchpool/candidates/',
        detail: (id: string | number) => `/benchpool/candidates/${id}/`,
        resumeFile: (id: string | number) => `/benchpool/candidates/${id}/resume-file/`,
        resumeDelete: (id: string | number) => `/benchpool/candidates/${id}/resume/`,
        resumeDownload: '/benchpool/candidates/resumes/download/',
    },
    master: {
        locationSearch: '/master/locations/search/',
    },
    whatsapp: {
        contacts: '/whatsapp/contacts/',
        contactUnreadCount: '/whatsapp/contacts/unread_count/',
        contactMarkRead: (id: string | number) => `/whatsapp/contacts/${id}/mark_read/`,
        contactGetOrCreateByPhone: '/whatsapp/contacts/get_or_create_by_phone/',
        contactSendTemplate: (id: string | number) => `/whatsapp/contacts/${id}/send_template/`,
        contactSendMessage: (id: string | number) => `/whatsapp/contacts/${id}/send_message/`,
        contactSendMedia: (id: string | number) => `/whatsapp/contacts/${id}/send_media/`,
        contactBulkSend: '/whatsapp/contacts/bulk_send/',
        messages: '/whatsapp/messages/',
        templates: '/whatsapp/templates/',
        templatesSyncMeta: '/whatsapp/templates/sync_meta/',
        templateDetail: (id: string | number) => `/whatsapp/templates/${id}/`,
    },
} as const;
