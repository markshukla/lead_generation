/** Shared back-navigation helpers for dashboard detail/nested routes. */

export const RETURN_TO_QUERY_PARAM = 'returnTo';

/** Routes whose logical parent is not derivable from URL segments alone. */
export const BACK_FALLBACK_OVERRIDES: Record<string, string> = {
    '/bulk-email': '/candidates',
};

/** Trailing segments stripped before removing a dynamic id segment. */
export const NESTED_ROUTE_SUFFIXES = new Set(['contact', 'edit', 'new']);

const MAX_RETURN_TO_LENGTH = 2048;

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizePathname(pathname: string): string {
    if (!pathname || pathname === '/') return '/';
    const trimmed = pathname.replace(/\/+$/, '') || '/';
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function isDynamicSegment(segment: string): boolean {
    if (!segment) return false;
    if (/^\d+$/.test(segment)) return true;
    return UUID_LIKE.test(segment);
}

export function sanitizeReturnTo(value: string | null | undefined): string | null {
    if (value == null) return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > MAX_RETURN_TO_LENGTH) return null;
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
    if (trimmed.includes(':')) return null;
    try {
        const url = new URL(trimmed, 'http://local.invalid');
        if (url.origin !== 'http://local.invalid') return null;
        return `${url.pathname}${url.search}`;
    } catch {
        return null;
    }
}

export function buildReturnTo(pathname: string, search: string): string {
    const path = normalizePathname(pathname);
    const query = search.startsWith('?') ? search : search ? `?${search.replace(/^\?/, '')}` : '';
    return `${path}${query}`;
}

export function appendReturnTo(href: string, returnTo: string): string {
    const safe = sanitizeReturnTo(returnTo);
    if (!safe) return href;

    const hashIndex = href.indexOf('#');
    const hrefWithoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
    const hash = hashIndex >= 0 ? href.slice(hashIndex) : '';

    const qIndex = hrefWithoutHash.indexOf('?');
    const base = qIndex >= 0 ? hrefWithoutHash.slice(0, qIndex) : hrefWithoutHash;
    const existingQuery = qIndex >= 0 ? hrefWithoutHash.slice(qIndex + 1) : '';
    const params = new URLSearchParams(existingQuery);
    params.set(RETURN_TO_QUERY_PARAM, safe);
    const query = params.toString();
    return `${base}?${query}${hash}`;
}

export function resolveFallbackHref(pathname: string): string {
    const normalized = normalizePathname(pathname);
    const override = BACK_FALLBACK_OVERRIDES[normalized];
    if (override) return override;

    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0) return '/dashboard';

    const maxPasses = segments.length + NESTED_ROUTE_SUFFIXES.size + 2;
    for (let pass = 0; pass < maxPasses; pass += 1) {
        let changed = false;

        while (segments.length > 0 && NESTED_ROUTE_SUFFIXES.has(segments[segments.length - 1]!)) {
            segments.pop();
            changed = true;
        }

        if (segments.length > 0 && isDynamicSegment(segments[segments.length - 1]!)) {
            segments.pop();
            changed = true;
        }

        if (!changed) break;
    }

    if (segments.length === 0) return '/dashboard';
    return `/${segments.join('/')}`;
}

export type NavigateBackRouter = {
    back: () => void;
    push: (href: string) => void;
};

export type NavigateBackSearchParams = {
    get: (name: string) => string | null;
};

export function navigateBackAction(options: {
    router: NavigateBackRouter;
    pathname: string;
    searchParams: NavigateBackSearchParams;
    historyLength: number;
    paramName?: string;
    fallbackOverride?: string | null;
}): void {
    const paramName = options.paramName ?? RETURN_TO_QUERY_PARAM;
    const fromQuery = sanitizeReturnTo(options.searchParams.get(paramName));
    if (fromQuery) {
        options.router.push(fromQuery);
        return;
    }

    if (options.historyLength > 1) {
        options.router.back();
        return;
    }

    const fallback =
        sanitizeReturnTo(options.fallbackOverride ?? null) ??
        resolveFallbackHref(options.pathname);
    options.router.push(fallback);
}

export function buildDetailHrefWithReturnTo(
    targetPath: string,
    currentPathname: string,
    currentSearch: string,
): string {
    const returnTo = buildReturnTo(currentPathname, currentSearch);
    return appendReturnTo(targetPath, returnTo);
}
