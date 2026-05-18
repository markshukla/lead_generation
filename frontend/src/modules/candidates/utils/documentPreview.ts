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

function extensionMime(pathOrUrl: string): string | null {
    const path = pathOrUrl.split(/[?#]/)[0].toLowerCase();
    if (path.endsWith('.pdf')) return 'application/pdf';
    if (path.endsWith('.docx')) {
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (path.endsWith('.doc')) return 'application/msword';
    if (path.endsWith('.txt')) return 'text/plain';
    return null;
}

function blobWithReadableType(blob: Blob, sourceUrl: string): Blob {
    const fromExt = extensionMime(sourceUrl);
    const rawType = blob.type?.split(';')[0]?.trim() || '';
    if (rawType && rawType !== 'application/octet-stream') {
        return blob;
    }
    if (fromExt) {
        return new Blob([blob], { type: fromExt });
    }
    return blob;
}

/** When S3/metadata lied with octet-stream, still recognize PDF for iframe embedding. */
async function coercePdfBlobIfMagic(blob: Blob): Promise<Blob> {
    if (blob.size < 5) return blob;
    const rawType = blob.type?.split(';')[0]?.trim() || '';
    if (rawType && rawType !== 'application/octet-stream') return blob;
    const head = await blob.slice(0, 5).arrayBuffer();
    const prefix = new TextDecoder('latin1').decode(head);
    if (prefix.startsWith('%PDF-')) {
        return new Blob([blob], { type: 'application/pdf' });
    }
    return blob;
}

export async function fetchDocumentArrayBuffer(absoluteUrl: string): Promise<ArrayBuffer> {
    const trimmed = absoluteUrl.trim();
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
        throw new Error('Expected an absolute document URL');
    }
    const headers: Record<string, string> = {};
    if (typeof window !== 'undefined') {
        if (isApiHostedUrl(trimmed)) {
            const token = localStorage.getItem('token');
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }
            const companyId = localStorage.getItem('company_id');
            if (companyId) {
                headers['X-Company-Id'] = companyId;
            }
        }
    }
    const res = await fetch(trimmed, {
        headers,
        mode: 'cors',
        credentials: 'omit',
    });
    if (!res.ok) throw new Error('fetch failed');
    return res.arrayBuffer();
}

/**
 * Resolve an absolute document URL for embedding (e.g. modal iframe).
 * Fetches into a blob when possible so iframe does not inherit Content-Disposition: attachment
 * (common on S3) and MIME is corrected for PDF/DOCX when the server sends octet-stream.
 */
export async function resolveDocumentPreviewObjectUrl(absoluteUrl: string): Promise<DocumentPreviewObjectUrl> {
    const trimmed = absoluteUrl.trim();
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
        return { url: absoluteUrl, revoke: () => {} };
    }

    const headers: Record<string, string> = {};
    if (typeof window !== 'undefined') {
        if (isApiHostedUrl(trimmed)) {
            const token = localStorage.getItem('token');
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }
            const companyId = localStorage.getItem('company_id');
            if (companyId) {
                headers['X-Company-Id'] = companyId;
            }
        }
    }

    try {
        const res = await fetch(trimmed, {
            headers,
            mode: 'cors',
            credentials: 'omit',
        });
        if (!res.ok) throw new Error('fetch failed');
        let blob = await res.blob();
        blob = await coercePdfBlobIfMagic(blob);
        const headerType = res.headers.get('Content-Type')?.split(';')[0]?.trim();
        let typed = blob;
        if (headerType && headerType !== 'application/octet-stream' && (!blob.type || blob.type === 'application/octet-stream')) {
            typed = new Blob([blob], { type: headerType });
        } else {
            typed = blobWithReadableType(blob, trimmed);
        }
        const url = URL.createObjectURL(typed);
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
    const companyId = typeof window !== 'undefined' ? window.localStorage.getItem('company_id') : null;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (companyId) {
        headers['X-Company-Id'] = companyId;
    }
    void (async () => {
        try {
            const res = await fetch(absoluteUrl, {
                headers,
                mode: 'cors',
                credentials: 'omit',
            });
            if (!res.ok) throw new Error('fetch failed');
            let blob = await res.blob();
            blob = await coercePdfBlobIfMagic(blob);
            const u = URL.createObjectURL(blob);
            newTab.location.href = u;
        } catch {
            newTab.location.href = absoluteUrl;
        }
    })();
}
