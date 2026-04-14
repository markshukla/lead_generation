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
        suggest: '/candidates/candidates/suggest/',
        export: '/candidates/candidates/export/',
    },
    notes: {
        list: '/notes/notes/',
        detail: (id: string | number) => `/notes/notes/${id}/`,
    },
    jobs: {
        list: '/jobs/job-descriptions/',
        detail: (id: string | number) => `/jobs/job-descriptions/${id}/`,
        stats: '/jobs/job-descriptions/stats/',
    }
} as const;
