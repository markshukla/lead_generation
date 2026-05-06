/**
 * Open API-hosted documents with auth; used by table + Add Candidate modals.
 */
export function resolveMediaUrl(href: string): string {
    const trimmed = href.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '');
    const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `${base}${path}`;
}

function isApiHostedUrl(absoluteUrl: string): boolean {
    try {
        const apiBase = new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000');
        const target = new URL(absoluteUrl);
        return apiBase.origin === target.origin;
    } catch {
        return false;
    }
}

/** URL for inline iframe preview; call `revoke` when discarding (no-op for plain HTTP URLs). */
export type DocumentPreviewObjectUrl = { url: string; revoke: () => void };

/**
 * Resolve an absolute document URL for embedding (e.g. modal iframe). Same auth rules as
 * {@link openSavedDocumentInNewTab}: API-origin URLs are fetched with Bearer token when present.
 */
export async function resolveDocumentPreviewObjectUrl(absoluteUrl: string): Promise<DocumentPreviewObjectUrl> {
    if (!isApiHostedUrl(absoluteUrl)) {
        return { url: absoluteUrl, revoke: () => {} };
    }
    const token = typeof window !== 'undefined' ? window.localStorage.getItem('token') : null;
    if (!token) {
        return { url: absoluteUrl, revoke: () => {} };
    }
    try {
        const res = await fetch(absoluteUrl, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error('fetch failed');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        return { url, revoke: () => URL.revokeObjectURL(url) };
    } catch {
        return { url: absoluteUrl, revoke: () => {} };
    }
}

export function openSavedDocumentInNewTab(absoluteUrl: string) {
    if (!isApiHostedUrl(absoluteUrl)) {
        window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    const token = typeof window !== 'undefined' ? window.localStorage.getItem('token') : null;
    if (!token) {
        window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    const newTab = window.open('about:blank', '_blank', 'noopener,noreferrer');
    if (!newTab) {
        window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    try {
        newTab.document.title = 'Loading…';
    } catch {
        /* cross-origin blank may throw in some browsers */
    }
    void (async () => {
        try {
            const res = await fetch(absoluteUrl, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) throw new Error('fetch failed');
            const blob = await res.blob();
            const u = URL.createObjectURL(blob);
            newTab.location.href = u;
        } catch {
            newTab.location.href = absoluteUrl;
        }
    })();
}
