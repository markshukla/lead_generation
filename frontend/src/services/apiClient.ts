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

let isRefreshing = false;
let refreshQueue: Array<{
    resolve: (token: string) => void;
    reject: (err: unknown) => void;
}> = [];

function processRefreshQueue(error: unknown, token: string | null = null) {
    refreshQueue.forEach(({ resolve, reject }) => {
        if (error) reject(error);
        else if (token) resolve(token);
    });
    refreshQueue = [];
}

function clearAuthAndRedirect() {
    if (typeof window === 'undefined') return;
    localStorage.clear();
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

// Interceptor to add auth token and company ID
apiClient.interceptors.request.use((config) => {
    config.baseURL = resolveApiBaseUrl();
    if (config.data instanceof FormData) {
        delete config.headers['Content-Type'];
    }
    if (typeof window !== 'undefined') {
        const token = localStorage.getItem('token');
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

        if (shouldSkipTokenRefresh(originalRequest.url) || originalRequest._retry) {
            clearAuthAndRedirect();
            return Promise.reject(error);
        }

        const refreshToken = localStorage.getItem('refresh_token');
        if (!refreshToken) {
            clearAuthAndRedirect();
            return Promise.reject(error);
        }

        if (isRefreshing) {
            return new Promise((resolve, reject) => {
                refreshQueue.push({
                    resolve: (token: string) => {
                        setAuthHeader(originalRequest, token);
                        resolve(apiClient(originalRequest));
                    },
                    reject,
                });
            });
        }

        originalRequest._retry = true;
        isRefreshing = true;

        try {
            const response = await axios.post(
                `${resolveApiBaseUrl()}${API_ROUTES.auth.tokenRefresh}`,
                { refresh: refreshToken },
                { headers: { 'Content-Type': 'application/json' }, timeout: 30_000 }
            );

            const payload = unwrapData<{ access: string; refresh?: string }>(response.data);
            const access = payload?.access;
            if (!access) {
                throw new Error('Invalid refresh response');
            }

            localStorage.setItem('token', access);
            if (payload.refresh) {
                localStorage.setItem('refresh_token', payload.refresh);
            }

            processRefreshQueue(null, access);
            setAuthHeader(originalRequest, access);
            return apiClient(originalRequest);
        } catch (refreshError) {
            processRefreshQueue(refreshError, null);
            clearAuthAndRedirect();
            return Promise.reject(refreshError);
        } finally {
            isRefreshing = false;
        }
    }
);
