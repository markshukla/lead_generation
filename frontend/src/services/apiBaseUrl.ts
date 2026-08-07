const LOCAL_API_DEFAULT = 'http://localhost:8000';

function normalizeBaseUrl(url: string): string {
    return url.replace(/\/$/, '');
}

function isLocalHostname(hostname: string): boolean {
    return hostname === 'localhost' || hostname === '127.0.0.1';
}

function envApiUrl(): string {
    return normalizeBaseUrl(process.env.NEXT_PUBLIC_API_URL || '');
}

function tryParseHttpUrl(url: string): URL | null {
    if (!url) return null;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

/**
 * Resolve the Django API base URL at request time.
 *
 * - **Local dev** (`localhost` / `127.0.0.1`): valid `NEXT_PUBLIC_API_URL` or `http://localhost:8000`
 * - **Deployed** (any other host): current page origin — works for EC2 IP, domain, http/https
 *   without rebuilding when the host changes (nginx proxies API paths to Django)
 * - **Explicit remote API** (`NEXT_PUBLIC_API_URL` set to a different host): use that URL
 *
 * Invalid `NEXT_PUBLIC_API_URL` values never propagate: on deployed hosts we fall back to
 * `window.location.origin` (safer than returning a typo like `abcxyz`, which would break every
 * API call). On localhost we fall back to `http://localhost:8000`.
 */
export function resolveApiBaseUrl(): string {
    const envUrl = envApiUrl();
    const parsedEnv = tryParseHttpUrl(envUrl);

    if (typeof window !== 'undefined') {
        const { hostname, origin } = window.location;

        if (isLocalHostname(hostname)) {
            if (parsedEnv) {
                return normalizeBaseUrl(parsedEnv.href);
            }
            if (envUrl) {
                console.warn('Invalid NEXT_PUBLIC_API_URL:', envUrl);
            }
            return LOCAL_API_DEFAULT;
        }

        if (envUrl) {
            if (!parsedEnv) {
                console.warn('Invalid NEXT_PUBLIC_API_URL:', envUrl);
                // Safer than returning the raw env string — same-origin nginx proxy still works.
                return origin;
            }
            const configuredHost = parsedEnv.hostname;
            if (!isLocalHostname(configuredHost) && configuredHost !== hostname) {
                return normalizeBaseUrl(parsedEnv.href);
            }
        }

        return origin;
    }

    if (parsedEnv) {
        return normalizeBaseUrl(parsedEnv.href);
    }
    if (envUrl) {
        console.warn('Invalid NEXT_PUBLIC_API_URL:', envUrl);
    }
    return LOCAL_API_DEFAULT;
}

export function resolveWebSocketBaseUrl(): string {
    const apiBase = resolveApiBaseUrl();
    if (apiBase.startsWith('https://')) {
        return `wss://${apiBase.slice('https://'.length)}`;
    }
    if (apiBase.startsWith('http://')) {
        return `ws://${apiBase.slice('http://'.length)}`;
    }
    return apiBase.replace(/^http/, 'ws');
}

export function resolveMediaUrl(path: string): string {
    if (!path) {
        return path;
    }
    if (path.startsWith('http://') || path.startsWith('https://')) {
        return path;
    }
    const normalized = path.startsWith('/') ? path : `/${path}`;
    return `${resolveApiBaseUrl()}${normalized}`;
}
