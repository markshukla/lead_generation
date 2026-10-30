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

/** IPv4 host in env often is a stale EC2 IP while users browse via nginx on a domain. */
function isIPv4Hostname(hostname: string): boolean {
    return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname);
}

/**
 * EC2/nginx deploy serves Django under the same host as Next.js (see deploy_frontend_ec2.sh).
 * Ignore cross-host ``NEXT_PUBLIC_API_URL`` when it would bypass that proxy (legacy IP, mixed content).
 * Distinct API hostnames (e.g. ``api.example.com`` over HTTPS) are still honored.
 */
function shouldPreferSameOriginOverCrossHostEnv(
    pageHostname: string,
    pageProtocol: string,
    parsedEnv: URL,
): boolean {
    const configuredHost = parsedEnv.hostname;
    if (configuredHost === pageHostname) {
        return true;
    }
    if (isLocalHostname(configuredHost)) {
        return true;
    }
    if (isIPv4Hostname(configuredHost)) {
        return true;
    }
    if (pageProtocol === 'https:' && parsedEnv.protocol === 'http:') {
        return true;
    }
    return false;
}

/**
 * Resolve the Django API base URL at request time.
 *
 * - **Local dev** (`localhost` / `127.0.0.1`): valid `NEXT_PUBLIC_API_URL` or `http://localhost:8000`
 * - **Deployed** (any other host): `window.location.origin` when nginx proxies API paths on the same host
 * - **Separate API host** (`NEXT_PUBLIC_API_URL` with a different HTTPS hostname): use that URL
 *
 * Invalid `NEXT_PUBLIC_API_URL` values never propagate: on deployed hosts we fall back to
 * `window.location.origin`. On localhost we fall back to `http://localhost:8000`.
 */
export function resolveApiBaseUrl(): string {
    const envUrl = envApiUrl();
    const parsedEnv = tryParseHttpUrl(envUrl);

    if (typeof window !== 'undefined') {
        const { hostname, origin, protocol } = window.location;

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
                return origin;
            }
            const configuredHost = parsedEnv.hostname;
            if (configuredHost !== hostname) {
                if (shouldPreferSameOriginOverCrossHostEnv(hostname, protocol, parsedEnv)) {
                    console.warn(
                        'NEXT_PUBLIC_API_URL host differs from page; using same-origin API proxy:',
                        origin,
                    );
                    return origin;
                }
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
