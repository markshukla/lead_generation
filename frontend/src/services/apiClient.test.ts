import axios, { type AxiosAdapter, type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_ROUTES } from '@/services/apiRoutes';

const EXPIRED_ACCESS = 'expired-access-token';
const NEW_ACCESS = 'new-access-token';
const OLD_REFRESH = 'old-refresh-token';
const NEW_REFRESH = 'new-refresh-token';

type RetryableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

function createStorage() {
    const store: Record<string, string> = {};
    return {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => {
            store[key] = value;
        },
        removeItem: (key: string) => {
            delete store[key];
        },
        clear: () => {
            for (const key of Object.keys(store)) {
                delete store[key];
            }
        },
        snapshot: () => ({ ...store }),
    };
}

function axios401(config: InternalAxiosRequestConfig): AxiosError {
    const error = new Error('Unauthorized') as AxiosError;
    error.response = { status: 401, data: {}, statusText: 'Unauthorized', headers: {}, config };
    error.config = config;
    error.isAxiosError = true;
    return error;
}

describe('apiClient concurrent refresh flow', () => {
    let storage: ReturnType<typeof createStorage>;
    let replaceMock: ReturnType<typeof vi.fn>;
    let refreshHttpCallCount: number;
    let apiClient: typeof import('./apiClient').apiClient;
    let axiosPostSpy: ReturnType<typeof vi.spyOn>;

    async function loadApiClient(adapter: AxiosAdapter) {
        vi.resetModules();
        const mod = await import('./apiClient');
        apiClient = mod.apiClient;
        apiClient.defaults.adapter = adapter;
        return apiClient;
    }

    function createAdapter(options?: { failAfterRetry?: boolean }) {
        return (async (config: RetryableConfig) => {
            const authHeader = String(config.headers?.Authorization ?? '');
            const token = authHeader.replace(/^Bearer\s+/i, '');

            if (options?.failAfterRetry && config._retry) {
                throw axios401(config);
            }

            if (token === EXPIRED_ACCESS) {
                throw axios401(config);
            }

            if (token && token !== EXPIRED_ACCESS) {
                return {
                    data: { success: true, data: { id: config.url } },
                    status: 200,
                    statusText: 'OK',
                    headers: {},
                    config,
                };
            }

            throw new Error(`Unexpected Authorization token: ${token || '(empty)'}`);
        }) as AxiosAdapter;
    }

    beforeEach(() => {
        storage = createStorage();
        storage.setItem('token', EXPIRED_ACCESS);
        storage.setItem('refresh_token', OLD_REFRESH);
        storage.setItem('user', JSON.stringify({ id: 1 }));
        storage.setItem('company_id', '42');

        replaceMock = vi.fn();
        refreshHttpCallCount = 0;

        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', {
            location: { replace: replaceMock },
        });

        axiosPostSpy = vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
            refreshHttpCallCount += 1;
            await new Promise((resolve) => setTimeout(resolve, 15));

            const refresh = (body as { refresh?: string })?.refresh;
            if (refresh === OLD_REFRESH) {
                return {
                    data: { success: true, data: { access: NEW_ACCESS, refresh: NEW_REFRESH } },
                    status: 200,
                    statusText: 'OK',
                    headers: {},
                    config: {} as InternalAxiosRequestConfig,
                };
            }

            const error = new Error('Refresh token is invalid') as AxiosError;
            error.response = {
                status: 401,
                data: { detail: 'Token is blacklisted' },
                statusText: 'Unauthorized',
                headers: {},
                config: {} as InternalAxiosRequestConfig,
            };
            error.isAxiosError = true;
            throw error;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('scenario 1–5: expired access + valid refresh, 10 concurrent 401s → one refresh, all replayed, no logout', async () => {
        const client = await loadApiClient(createAdapter());

        const results = await Promise.all(
            Array.from({ length: 10 }, (_, index) => client.get(`/leads/?page=${index + 1}`)),
        );

        expect(refreshHttpCallCount).toBe(1);
        expect(axiosPostSpy).toHaveBeenCalledTimes(1);
        expect(axiosPostSpy.mock.calls[0]?.[0]).toContain(API_ROUTES.auth.tokenRefresh);
        expect(results).toHaveLength(10);
        expect(results.every((response) => response.status === 200)).toBe(true);
        expect(storage.getItem('token')).toBe(NEW_ACCESS);
        expect(storage.getItem('refresh_token')).toBe(NEW_REFRESH);
        expect(replaceMock).not.toHaveBeenCalled();
    });

    it('scenario 6: logout only when refresh endpoint returns 401', async () => {
        axiosPostSpy.mockReset();
        axiosPostSpy.mockRejectedValueOnce(
            Object.assign(new Error('Unauthorized'), {
                response: { status: 401, data: { detail: 'invalid' } },
                isAxiosError: true,
            }),
        );

        const client = await loadApiClient(createAdapter());

        await expect(client.get('/leads/')).rejects.toBeDefined();
        expect(axiosPostSpy).toHaveBeenCalledTimes(1);
        expect(replaceMock).toHaveBeenCalledWith('/login');
        expect(storage.getItem('token')).toBeNull();
        expect(storage.getItem('refresh_token')).toBeNull();
    });

    it('scenario 6b: logout when refresh endpoint returns 403', async () => {
        axiosPostSpy.mockReset();
        axiosPostSpy.mockRejectedValueOnce(
            Object.assign(new Error('Forbidden'), {
                response: { status: 403, data: { detail: 'forbidden' } },
                isAxiosError: true,
            }),
        );

        const client = await loadApiClient(createAdapter());
        await expect(client.get('/leads/')).rejects.toBeDefined();
        expect(replaceMock).toHaveBeenCalledWith('/login');
    });

    it('scenario 6c: network refresh failure does not logout', async () => {
        axiosPostSpy.mockReset();
        axiosPostSpy.mockRejectedValueOnce(new Error('Network Error'));

        const client = await loadApiClient(createAdapter());
        await expect(client.get('/leads/')).rejects.toThrow('Network Error');
        expect(replaceMock).not.toHaveBeenCalled();
        expect(storage.getItem('refresh_token')).toBe(OLD_REFRESH);
    });

    it('scenario 5b: post-retry 401 does not logout when refresh succeeded', async () => {
        const client = await loadApiClient(createAdapter({ failAfterRetry: true }));

        await expect(client.get('/leads/')).rejects.toBeDefined();
        expect(refreshHttpCallCount).toBe(1);
        expect(storage.getItem('token')).toBe(NEW_ACCESS);
        expect(storage.getItem('refresh_token')).toBe(NEW_REFRESH);
        expect(replaceMock).not.toHaveBeenCalled();
    });

    it('scenario 7–8: refresh token rotation — second refresh uses rotated token, no duplicate in-flight refresh', async () => {
        const client = await loadApiClient(createAdapter());

        await client.get('/leads/?page=1');
        expect(refreshHttpCallCount).toBe(1);
        expect(storage.getItem('refresh_token')).toBe(NEW_REFRESH);

        axiosPostSpy.mockImplementation(async (_url, body) => {
            const refresh = (body as { refresh?: string })?.refresh;
            expect(refresh).toBe(NEW_REFRESH);
            return {
                data: { success: true, data: { access: 'second-access', refresh: 'third-refresh' } },
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as InternalAxiosRequestConfig,
            };
        });

        storage.setItem('token', EXPIRED_ACCESS);
        const secondWave = await Promise.all([
            client.get('/leads/?page=2'),
            client.get('/leads/?page=3'),
        ]);

        expect(secondWave).toHaveLength(2);
        expect(axiosPostSpy).toHaveBeenCalledTimes(2);
        expect(storage.getItem('token')).toBe('second-access');
        expect(storage.getItem('refresh_token')).toBe('third-refresh');
        expect(replaceMock).not.toHaveBeenCalled();
    });

    it('scenario 8: concurrent callers share one in-flight refresh promise', async () => {
        let refreshStarted = 0;
        let refreshFinished = 0;

        axiosPostSpy.mockImplementation(async () => {
            refreshStarted += 1;
            await new Promise((resolve) => setTimeout(resolve, 40));
            refreshFinished += 1;
            return {
                data: { success: true, data: { access: NEW_ACCESS, refresh: NEW_REFRESH } },
                status: 200,
                statusText: 'OK',
                headers: {},
                config: {} as InternalAxiosRequestConfig,
            };
        });

        const client = await loadApiClient(createAdapter());
        const pending = Promise.all(
            Array.from({ length: 10 }, (_, index) => client.get(`/leads/?page=${index + 1}`)),
        );

        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(refreshStarted).toBe(1);
        expect(refreshFinished).toBe(0);

        await pending;
        expect(refreshStarted).toBe(1);
        expect(refreshFinished).toBe(1);
        expect(axiosPostSpy).toHaveBeenCalledTimes(1);
    });
});
