/**
 * Null-safe resolution and validation for API-hosted document hrefs.
 * Preview/blob logic lives in documentPreview.ts; UI uses DocumentOpenButton.
 */

import { resolveApiBaseUrl } from '@/services/apiBaseUrl';

export type DocumentLinkStatus = 'missing' | 'invalid' | 'ready';

export type ResolvedDocumentLink = {
    readonly href: string;
    readonly absoluteUrl: string;
};

export type DocumentLinkState =
    | { status: 'missing'; link: null }
    | { status: 'invalid'; link: null }
    | { status: 'ready'; link: ResolvedDocumentLink };

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

export function getApiBaseUrl(): string {
    return resolveApiBaseUrl();
}

export function isAbsoluteHttpUrl(url: string): boolean {
    return url.startsWith('http://') || url.startsWith('https://');
}

/** Trim and reject empty / whitespace-only hrefs. */
export function normalizeDocumentHref(href: string | null | undefined): string | null {
    if (href == null) return null;
    const trimmed = href.trim();
    return trimmed.length > 0 ? trimmed : null;
}

/** Structural checks before resolving against the API base. */
export function isValidDocumentHref(href: string): boolean {
    if (CONTROL_CHAR_RE.test(href)) return false;
    if (isAbsoluteHttpUrl(href)) {
        try {
            const parsed = new URL(href);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
            return false;
        }
    }
    return href.length > 0;
}

export function isResolvableDocumentHref(
    href: string | null | undefined,
): href is string {
    const normalized = normalizeDocumentHref(href);
    return normalized !== null && isValidDocumentHref(normalized);
}

/**
 * Resolve a stored media path or absolute URL to a browser-openable absolute URL.
 * Returns null when the href is missing or fails validation.
 */
export function resolveMediaUrl(href: string | null | undefined): string | null {
    const normalized = normalizeDocumentHref(href);
    if (!normalized || !isValidDocumentHref(normalized)) return null;
    if (isAbsoluteHttpUrl(normalized)) return normalized;
    const base = getApiBaseUrl();
    const path = normalized.startsWith('/') ? normalized : `/${normalized}`;
    return `${base}${path}`;
}

export function resolveDocumentLink(input: {
    href?: string | null | undefined;
    absoluteUrl?: string | null | undefined;
}): ResolvedDocumentLink | null {
    const direct = normalizeDocumentHref(input.absoluteUrl);
    if (direct) {
        if (!isValidDocumentHref(direct)) return null;
        const absoluteUrl = isAbsoluteHttpUrl(direct) ? direct : resolveMediaUrl(direct);
        if (!absoluteUrl) return null;
        return { href: direct, absoluteUrl };
    }

    const href = normalizeDocumentHref(input.href);
    if (!href || !isValidDocumentHref(href)) return null;
    const absoluteUrl = resolveMediaUrl(href);
    if (!absoluteUrl) return null;
    return { href, absoluteUrl };
}

export function getDocumentLinkState(href: string | null | undefined): DocumentLinkState {
    const normalized = normalizeDocumentHref(href);
    if (!normalized) {
        return { status: 'missing', link: null };
    }
    if (!isValidDocumentHref(normalized)) {
        return { status: 'invalid', link: null };
    }
    const absoluteUrl = resolveMediaUrl(normalized);
    if (!absoluteUrl) {
        return { status: 'invalid', link: null };
    }
    return { status: 'ready', link: { href: normalized, absoluteUrl } };
}

export function requireResolvedDocumentLink(input: {
    href?: string | null | undefined;
    absoluteUrl?: string | null | undefined;
}): ResolvedDocumentLink {
    const link = resolveDocumentLink(input);
    if (!link) {
        throw new Error('No document available to open or preview');
    }
    return link;
}
