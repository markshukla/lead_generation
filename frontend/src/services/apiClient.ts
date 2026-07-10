import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { unwrapData } from '@/lib/apiUtils';
import { resolveApiBaseUrl } from '@/services/apiBaseUrl';
import { API_ROUTES } from '@/services/apiRoutes';

export { resolveApiBaseUrl } from '@/services/apiBaseUrl';

export const apiClient = axios.create({
    timeout: 30_000,
    headers: {
        'Content-Type': 'application/json',
    },
});

type RetryableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

let refreshInFlight: Promise<string> | null = null;

function getStoredAuthState() {
    if (typeof window === 'undefined') {
        return { token: false, refresh: false };
    }
    return {
        token: Boolean(localStorage.getItem('token')),
        refresh: Boolean(localStorage.getItem('refresh_token')),
    };
}

function logAuthEvent(event: 'REQUEST' | 'REFRESH' | 'LOGOUT' | 'REDIRECT', details: Record<string, unknown>) {
    console.info(`[AUTH ${event}]`, {
        file: 'frontend/src/services/apiClient.ts',
        ...details,
        ...getStoredAuthState(),
    });
}

function clearAuthStorageAndRedirect(reason: string) {
    if (typeof window === 'undefined') return;
    logAuthEvent('LOGOUT', {
        function: 'clearAuthStorageAndRedirect',
        reason,
    });
    localStorage.removeItem('token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    localStorage.removeItem('company_id');
    console.info('[AUTH REDIRECT]', {
        file: 'frontend/src/services/apiClient.ts',
        function: 'clearAuthStorageAndRedirect',
        reason,
        target: '/login',
        token: false,
        refresh: false,
    });
    window.location.replace('/login');
}

function shouldSkipTokenRefresh(url: string | undefined): boolean {
    if (!url) return false;
    return (
        url.includes(API_ROUTES.auth.tokenRefresh) ||
        url.includes(API_ROUTES.auth.login) ||
        url.includes(API_ROUTES.auth.logout) ||
        url.includes(API_ROUTES.auth.googleSSO)
    );
}

function setAuthHeader(config: InternalAxiosRequestConfig, token: string) {
    config.headers.Authorization = `Bearer ${token}`;
}

function isRefreshAuthFailure(error: unknown): boolean {
    const status = (error as AxiosError)?.response?.status;
    return status === 401 || status === 403;
}

async function performTokenRefresh(): Promise<string> {
    const refreshToken = localStorage.getItem('refresh_token');
    logAuthEvent('REFRESH', {
        function: 'performTokenRefresh',
        reason: 'refresh invoked',
        refreshTokenLoaded: Boolean(refreshToken),
    });
    if (!refreshToken) {
        throw new Error('NO_REFRESH_TOKEN');
    }

    const response = await axios.post(
        `${resolveApiBaseUrl()}${API_ROUTES.auth.tokenRefresh}`,
        { refresh: refreshToken },
        { headers: { 'Content-Type': 'application/json' }, timeout: 30_000 },
    );

    const payload = unwrapData<{ access: string; refresh?: string }>(response.data);
    const access = payload?.access;
    if (!access) {
        throw new Error('INVALID_REFRESH_RESPONSE');
    }

    localStorage.setItem('token', access);
    if (payload.refresh) {
        localStorage.setItem('refresh_token', payload.refresh);
    }
    logAuthEvent('REFRESH', {
        function: 'performTokenRefresh',
        reason: 'refresh succeeded',
        rotatedRefresh: Boolean(payload.refresh),
    });

    return access;
}

/** Single shared refresh promise so concurrent 401s issue exactly one refresh call. */
function refreshAccessToken(): Promise<string> {
    if (!refreshInFlight) {
        refreshInFlight = performTokenRefresh().finally(() => {
            refreshInFlight = null;
        });
    }
    return refreshInFlight;
}

// Interceptor to add auth token and company ID
apiClient.interceptors.request.use((config) => {
    config.baseURL = resolveApiBaseUrl();
    if (config.data instanceof FormData) {
        delete config.headers['Content-Type'];
    }
    if (typeof window !== 'undefined') {
        const token = localStorage.getItem('token');
        console.info('[AUTH REQUEST]', {
            file: 'frontend/src/services/apiClient.ts',
            function: 'request interceptor',
            reason: 'token loaded for request',
            url: config.url,
            token: Boolean(token),
            refresh: Boolean(localStorage.getItem('refresh_token')),
        });
        if (token) {
            setAuthHeader(config, token);
        }
        const companyId = localStorage.getItem('company_id');
        if (companyId) {
            config.headers['X-Company-Id'] = companyId;
        }
    }
    return config;
});

// Interceptor: refresh access token on 401, then retry the original request
apiClient.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
        const originalRequest = error.config as RetryableConfig | undefined;

        if (
            error.response?.status !== 401 ||
            typeof window === 'undefined' ||
            !originalRequest
        ) {
            return Promise.reject(error);
        }

        if (shouldSkipTokenRefresh(originalRequest.url)) {
            clearAuthStorageAndRedirect(`401 from auth endpoint: ${originalRequest.url ?? 'unknown'}`);
            return Promise.reject(error);
        }

        // Already retried once after a successful refresh — do not wipe the session.
        if (originalRequest._retry) {
            return Promise.reject(error);
        }

        originalRequest._retry = true;

        try {
            const access = await refreshAccessToken();
            setAuthHeader(originalRequest, access);
            return apiClient(originalRequest);
        } catch (refreshError) {
            const message = refreshError instanceof Error ? refreshError.message : '';
            if (
                message === 'NO_REFRESH_TOKEN' ||
                message === 'INVALID_REFRESH_RESPONSE' ||
                isRefreshAuthFailure(refreshError)
            ) {
                clearAuthStorageAndRedirect(`refresh failed: ${message || (refreshError as AxiosError)?.response?.status || 'unknown'}`);
            }
            return Promise.reject(refreshError);
        }
    },
);
