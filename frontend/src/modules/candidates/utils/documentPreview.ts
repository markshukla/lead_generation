import {
    getApiBaseUrl,
    isAbsoluteHttpUrl,
    requireResolvedDocumentLink,
    resolveDocumentLink,
    resolveMediaUrl,
} from '@/modules/candidates/utils/documentLink';

export {
    getApiBaseUrl,
    getDocumentLinkState,
    isResolvableDocumentHref,
    isValidDocumentHref,
    normalizeDocumentHref,
    resolveDocumentLink,
    resolveMediaUrl,
    type DocumentLinkState,
    type DocumentLinkStatus,
    type ResolvedDocumentLink,
} from '@/modules/candidates/utils/documentLink';

export { createDocumentOpenClickHandler, openDocumentHrefInNewTab } from '@/modules/candidates/utils/documentActions';

function isApiHostedUrl(absoluteUrl: string): boolean {
    try {
        const apiBase = new URL(getApiBaseUrl());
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
    if (!isAbsoluteHttpUrl(trimmed)) {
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
    if (!isAbsoluteHttpUrl(trimmed)) {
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

export type DocumentPreviewKind = 'pdf' | 'docx' | 'txt' | 'other';

export type EmbeddedDocumentPreview = {
    url: string;
    revoke: () => void;
    sandboxed: boolean;
};

export function documentPreviewKind(
    file: File | null,
    savedHref: string | null | undefined,
): DocumentPreviewKind {
    const extOf = (name: string) => {
        const base = name.split(/[?#]/)[0].toLowerCase();
        if (base.endsWith('.docx')) return 'docx' as const;
        if (base.endsWith('.txt')) return 'txt' as const;
        if (base.endsWith('.pdf')) return 'pdf' as const;
        return 'other' as const;
    };
    if (file) {
        const type = file.type;
        if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
        if (type === 'text/plain') return 'txt';
        if (type === 'application/pdf') return 'pdf';
        return extOf(file.name);
    }
    if (savedHref) return extOf(savedHref);
    return 'other';
}

export function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** Full HTML document for iframe / new-tab preview of DOCX (via mammoth) or TXT. */
export function wrapDocumentPreviewHtmlDocument(innerBody: string): string {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><style>
      body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.55;padding:1rem 1.25rem;color:#111827;max-width:52rem;margin:0 auto}
      table{border-collapse:collapse;width:100%;margin:1rem 0;font-size:0.925rem}
      td,th{border:1px solid #e5e7eb;padding:.4rem .55rem;vertical-align:top}
      img{max-width:100%;height:auto}
      pre{white-space:pre-wrap;word-break:break-word;margin:0;font-size:0.9rem}
    </style></head><body>${innerBody}</body></html>`;
}

/** Ensures PDF uploads open in-browser when the browser left `File.type` empty. */
export function fileToPdfPreviewBlob(file: File): Blob {
    const pdfByName = /\.pdf$/i.test(file.name);
    const weakType = !file.type || file.type === 'application/octet-stream';
    if (pdfByName && weakType) {
        return new Blob([file], { type: 'application/pdf' });
    }
    return file;
}

async function loadDocumentBytes(options: {
    file: File | null;
    savedHref?: string | null;
    savedAbsoluteUrl?: string;
}): Promise<ArrayBuffer> {
    if (options.file) {
        return options.file.arrayBuffer();
    }
    const link = resolveDocumentLink({
        href: options.savedHref,
        absoluteUrl: options.savedAbsoluteUrl,
    });
    if (!link) {
        throw new Error('No document to preview');
    }
    return fetchDocumentArrayBuffer(link.absoluteUrl);
}

export function pushHtmlPreviewToNewTab(innerBody: string): void {
    const blob = new Blob([wrapDocumentPreviewHtmlDocument(innerBody)], {
        type: 'text/html;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) {
        window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } else {
        URL.revokeObjectURL(url);
    }
}

/**
 * PDF open-parameters (navpanes) help Chromium hide the thumbnail pane for https PDFs.
 * Never append `#...` to `blob:` URLs — Chrome then fails to embed the PDF and may show a Save dialog
 * naming the blob UUID.
 */
export function pdfPreviewIframeSrc(
    objectUrl: string,
    file: File | null,
    savedHref: string | null | undefined,
): string {
    const fromFile =
        file !== null &&
        (file.type === 'application/pdf' || /\.pdf$/i.test(file.name));
    const path = (savedHref ?? '').split(/[?#]/)[0].toLowerCase();
    const fromSaved = !file && path.endsWith('.pdf');
    if (!fromFile && !fromSaved) return objectUrl;
    if (objectUrl.startsWith('blob:')) {
        return objectUrl;
    }
    const frag = 'navpanes=0&pagemode=none';
    return objectUrl.includes('#') ? `${objectUrl}&${frag}` : `${objectUrl}#${frag}`;
}

export async function buildEmbeddedDocumentPreview(options: {
    file: File | null;
    savedHref?: string | null;
    savedAbsoluteUrl?: string;
}): Promise<EmbeddedDocumentPreview> {
    const savedHref = options.savedHref ?? null;
    const kind = documentPreviewKind(options.file, savedHref);

    if (kind === 'docx') {
        const arrayBuffer = await loadDocumentBytes(options);
        const mammoth = await import('mammoth');
        const { value } = await mammoth.convertToHtml({ arrayBuffer });
        const blob = new Blob([wrapDocumentPreviewHtmlDocument(value)], {
            type: 'text/html;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        return { url, revoke: () => URL.revokeObjectURL(url), sandboxed: true };
    }

    if (kind === 'txt') {
        const arrayBuffer = await loadDocumentBytes(options);
        const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);
        const blob = new Blob(
            [wrapDocumentPreviewHtmlDocument(`<pre>${escapeHtml(text)}</pre>`)],
            { type: 'text/html;charset=utf-8' },
        );
        const url = URL.createObjectURL(blob);
        return { url, revoke: () => URL.revokeObjectURL(url), sandboxed: true };
    }

    if (options.file) {
        const blob = fileToPdfPreviewBlob(options.file);
        const url = URL.createObjectURL(blob);
        return { url, revoke: () => URL.revokeObjectURL(url), sandboxed: false };
    }

    const link = requireResolvedDocumentLink({
        href: savedHref,
        absoluteUrl: options.savedAbsoluteUrl,
    });
    const { url, revoke } = await resolveDocumentPreviewObjectUrl(link.absoluteUrl);
    return { url, revoke, sandboxed: false };
}

export async function openDocumentInNewTab(options: {
    file: File | null;
    savedHref?: string | null;
    savedAbsoluteUrl?: string;
}): Promise<void> {
    const savedHref = options.savedHref ?? null;
    const kind = documentPreviewKind(options.file, savedHref);

    if (kind === 'docx') {
        const arrayBuffer = await loadDocumentBytes(options);
        const mammoth = await import('mammoth');
        const { value } = await mammoth.convertToHtml({ arrayBuffer });
        pushHtmlPreviewToNewTab(value);
        return;
    }

    if (kind === 'txt') {
        const arrayBuffer = await loadDocumentBytes(options);
        const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);
        pushHtmlPreviewToNewTab(`<pre>${escapeHtml(text)}</pre>`);
        return;
    }

    if (options.file) {
        const url = URL.createObjectURL(fileToPdfPreviewBlob(options.file));
        const opened = window.open(url, '_blank', 'noopener,noreferrer');
        if (!opened) URL.revokeObjectURL(url);
        return;
    }

    const link = requireResolvedDocumentLink({
        href: savedHref,
        absoluteUrl: options.savedAbsoluteUrl,
    });
    openSavedDocumentInNewTab(link.absoluteUrl);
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
