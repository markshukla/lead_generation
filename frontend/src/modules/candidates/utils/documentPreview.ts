import {
    DocumentFetchError,
    getDocumentPreviewErrorMessage,
} from '@/lib/apiUtils';
import {
    getApiBaseUrl,
    isAbsoluteHttpUrl,
    requireResolvedDocumentLink,
    resolveDocumentLink,
} from '@/modules/candidates/utils/documentLink';
import { buildHtmlDocument } from '@/shared/html/buildHtmlDocument';
import { escapeHtml } from '@/shared/html/escapeHtml';
import { sanitizeRichHtml } from '@/shared/html';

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

export type DocumentPreviewWindow = Window | null;

export function openDocumentPreviewPlaceholder(): DocumentPreviewWindow {
    if (typeof window === 'undefined') return null;
    try {
        // Do NOT pass noopener/noreferrer here — browsers return null from window.open()
        // when noopener is set, which makes every click look "pop-up blocked" even when allowed.
        const previewWindow = window.open('about:blank', '_blank');
        if (previewWindow) {
            previewWindow.opener = null;
            try {
                previewWindow.document.title = 'Loading document…';
                const message = previewWindow.document.createElement('p');
                message.style.fontFamily = 'system-ui,sans-serif';
                message.style.padding = '24px';
                message.style.color = '#444';
                message.textContent = 'Loading document…';
                previewWindow.document.body.replaceChildren(message);
            } catch {
                // Ignore if the blank document is not writable in this browser.
            }
        }
        return previewWindow;
    } catch {
        return null;
    }
}

export function documentPreviewRequiresAsyncFetch(options: {
    absoluteUrl: string;
    savedHref?: string | null;
    previewFetchUrl?: string | null;
}): boolean {
    const { absoluteUrl, savedHref, previewFetchUrl } = options;
    if (savedHref && previewFetchUrl && isApiHostedDocumentUrl(previewFetchUrl)) {
        return true;
    }
    if (isApiHostedUrl(absoluteUrl)) {
        return true;
    }
    const kind = documentPreviewKind(null, savedHref ?? absoluteUrl);
    return kind === 'docx' || kind === 'txt' || kind === 'other';
}

function openPreviewInExistingWindow(previewWindow: DocumentPreviewWindow | undefined, url: string): boolean {
    if (previewWindow && !previewWindow.closed) {
        previewWindow.location.replace(url);
        return true;
    }
    return false;
}

function isApiHostedUrl(absoluteUrl: string): boolean {
    try {
        const apiBase = new URL(getApiBaseUrl());
        const target = new URL(absoluteUrl);
        return apiBase.origin === target.origin;
    } catch {
        return false;
    }
}

export function isApiHostedDocumentUrl(absoluteUrl: string): boolean {
    return isApiHostedUrl(absoluteUrl);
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

function buildApiDocumentAuthHeaders(absoluteUrl: string): Record<string, string> {
    const headers: Record<string, string> = {};
    if (typeof window === 'undefined' || !isApiHostedUrl(absoluteUrl)) {
        return headers;
    }
    const token = localStorage.getItem('token');
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    const companyId = localStorage.getItem('company_id');
    if (companyId) {
        headers['X-Company-Id'] = companyId;
    }
    return headers;
}

async function parseFetchResponseBody(res: Response): Promise<unknown> {
    const contentType = res.headers.get('Content-Type') ?? '';
    if (!contentType.includes('application/json')) {
        return undefined;
    }
    try {
        return await res.json();
    } catch {
        return undefined;
    }
}

async function throwDocumentFetchError(res: Response): Promise<never> {
    const data = await parseFetchResponseBody(res);
    throw new DocumentFetchError(
        getDocumentPreviewErrorMessage(new DocumentFetchError('', res.status, data)),
        res.status,
        data,
    );
}

async function fetchDocumentResponse(absoluteUrl: string): Promise<Response> {
    const trimmed = absoluteUrl.trim();
    if (!isAbsoluteHttpUrl(trimmed)) {
        throw new Error('Expected an absolute document URL');
    }
    const res = await fetch(trimmed, {
        headers: buildApiDocumentAuthHeaders(trimmed),
        mode: 'cors',
        credentials: 'omit',
    });
    if (!res.ok) {
        await throwDocumentFetchError(res);
    }
    return res;
}

export async function fetchDocumentArrayBuffer(absoluteUrl: string): Promise<ArrayBuffer> {
    const res = await fetchDocumentResponse(absoluteUrl);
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

    const headers = buildApiDocumentAuthHeaders(trimmed);

    try {
        const res = await fetch(trimmed, {
            headers,
            mode: 'cors',
            credentials: 'omit',
        });
        if (!res.ok) {
            await throwDocumentFetchError(res);
        }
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
    } catch (err) {
        if (isApiHostedUrl(trimmed)) {
            throw err;
        }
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

export { escapeHtml } from '@/shared/html/escapeHtml';

export type DocumentDownloadAction = {
    href: string;
    filename: string;
    blobUrl?: string;
    preparedInPreviewTab?: boolean;
    previewSourceBase64?: string;
    previewSourceMime?: string;
};

function savedHrefBasename(savedHref: string | null | undefined): string {
    if (!savedHref?.trim()) return 'document';
    const base = savedHref.split(/[?#]/)[0].split('/').pop()?.trim();
    return base && base.length > 0 ? base : 'document';
}

function mimeTypeForSavedHref(savedHref: string | null | undefined): string | undefined {
    if (!savedHref) return undefined;
    return extensionMime(savedHref) ?? undefined;
}

function buildDownloadToolbarMarkup(download: DocumentDownloadAction): string {
    const safeName = escapeHtml(download.filename);
    const safeUrl = escapeHtml(download.href);
    if (download.preparedInPreviewTab && download.previewSourceBase64 && download.previewSourceMime) {
        return `<div class="doc-toolbar"><a class="doc-download" href="#" download="${safeName}" data-download-filename="${safeName}" data-download-mime="${escapeHtml(download.previewSourceMime)}" data-download-bytes="${download.previewSourceBase64}">Download original file</a><span class="doc-filename">${safeName}</span></div>`;
    }
    return `<div class="doc-toolbar"><a class="doc-download" href="${safeUrl}" download="${safeName}">Download original file</a><span class="doc-filename">${safeName}</span></div>`;
}

function buildDownloadToolbarScript(): string {
    const source = String.raw`(() => {
  const anchor = document.querySelector('.doc-download');
  if (!(anchor instanceof HTMLAnchorElement)) return;
  const base64 = anchor.dataset.downloadBytes;
  const mime = anchor.dataset.downloadMime;
  if (!base64 || !mime) return;
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    const downloadUrl = URL.createObjectURL(blob);
    anchor.href = downloadUrl;
    window.addEventListener('beforeunload', () => {
      URL.revokeObjectURL(downloadUrl);
    });
  } catch (_error) {}
})();`;
    return `<script>${source}</script>`;
}

const DOCUMENT_PREVIEW_BASE_STYLES = `
      body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.55;padding:0;margin:0;color:#111827;background:#fff}
      .doc-toolbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:12px;padding:10px 16px;background:#f9fafb;border-bottom:1px solid #e5e7eb}
      .doc-download{display:inline-flex;align-items:center;padding:6px 12px;border-radius:8px;background:#7c3aed;color:#fff!important;font-size:13px;font-weight:600;text-decoration:none}
      .doc-download:hover{background:#6d28d9}
      .doc-filename{font-size:12px;color:#6b7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .doc-content{padding:1rem 1.25rem;max-width:52rem;margin:0 auto}
      table{border-collapse:collapse;width:100%;margin:1rem 0;font-size:0.925rem}
      td,th{border:1px solid #e5e7eb;padding:.4rem .55rem;vertical-align:top}
      img{max-width:100%;height:auto}
      pre{white-space:pre-wrap;word-break:break-word;margin:0;font-size:0.9rem}
      .doc-pdf-frame{display:block;width:100%;height:calc(100vh - 49px);border:0}
`;

export function wrapDocumentPreviewHtmlDocument(
    innerBody: string,
    download?: DocumentDownloadAction,
): string {
    const safeInnerBody = sanitizeRichHtml(innerBody);
    const toolbar = download ? buildDownloadToolbarMarkup(download) : '';
    const script = download?.preparedInPreviewTab ? buildDownloadToolbarScript() : '';
    return buildHtmlDocument({
        title: download?.filename ?? 'Document preview',
        bodyHtml: `${toolbar}${script}<div class="doc-content">${safeInnerBody}</div>`,
        styles: DOCUMENT_PREVIEW_BASE_STYLES,
    });
}

function wrapPdfPreviewHtmlDocument(pdfBlobUrl: string, download: DocumentDownloadAction): string {
    const toolbar = buildDownloadToolbarMarkup(download);
    const script = download.preparedInPreviewTab ? buildDownloadToolbarScript() : '';
    const safePdfUrl = escapeHtml(pdfBlobUrl);
    return buildHtmlDocument({
        title: download.filename,
        bodyHtml: `${toolbar}${script}<iframe class="doc-pdf-frame" src="${safePdfUrl}" title="${escapeHtml(download.filename)}"></iframe>`,
        styles: DOCUMENT_PREVIEW_BASE_STYLES,
    });
}

function filenameFromContentDisposition(header: string | null): string | null {
    if (!header) return null;
    const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
        try {
            return decodeURIComponent(utf8Match[1].trim());
        } catch {
            return utf8Match[1].trim();
        }
    }
    const quoted = header.match(/filename="([^"]+)"/i);
    if (quoted?.[1]) return quoted[1].trim();
    const plain = header.match(/filename=([^;]+)/i);
    if (plain?.[1]) return plain[1].trim().replace(/^"|"$/g, '');
    return null;
}

function resolveSavedDocumentFilename(
    absoluteUrl: string,
    savedHref: string | null | undefined,
    contentDisposition: string | null,
): string {
    if (savedHref?.trim()) {
        return savedHrefBasename(savedHref);
    }
    const fromHeader = filenameFromContentDisposition(contentDisposition);
    if (fromHeader) return fromHeader;
    const fromUrl = absoluteUrl.split(/[?#]/)[0].split('/').pop()?.trim();
    if (fromUrl && fromUrl.length > 0) {
        return fromUrl;
    }
    return 'document';
}

function scheduleBlobRevoke(url: string, delayMs = 120_000): void {
    if (typeof window !== 'undefined') {
        window.setTimeout(() => URL.revokeObjectURL(url), delayMs);
    }
}

/** Detect PDF/DOCX from file magic when the URL has no extension. */
function sniffKindFromArrayBuffer(buffer: ArrayBuffer): DocumentPreviewKind {
    if (buffer.byteLength < 4) return 'other';
    const head = new Uint8Array(buffer.slice(0, 5));
    const pdfPrefix = String.fromCharCode(...head.slice(0, Math.min(5, head.length)));
    if (pdfPrefix.startsWith('%PDF-')) return 'pdf';
    // DOCX is a ZIP archive (PK..)
    if (head[0] === 0x50 && head[1] === 0x4b) return 'docx';
    return 'other';
}

function previewKindFromContentType(contentType: string | null | undefined): DocumentPreviewKind {
    const normalized = contentType?.split(';')[0]?.trim().toLowerCase();
    if (normalized === 'application/pdf') return 'pdf';
    if (normalized === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        return 'docx';
    }
    if (normalized === 'text/plain') return 'txt';
    return 'other';
}

async function renderDocxHtmlPreviewInNewTab(
    arrayBuffer: ArrayBuffer,
    savedHref: string | null | undefined,
    file: File | null,
    prepareDownloadInPreviewTab = false,
    previewWindow?: DocumentPreviewWindow,
): Promise<void> {
    const download = createDownloadActionFromBytes(arrayBuffer, savedHref, file, {
        prepareInPreviewTab: prepareDownloadInPreviewTab,
    });
    const mammoth = await import('mammoth');
    const { value } = await mammoth.convertToHtml({ arrayBuffer });
    pushHtmlPreviewToNewTab(value, download, previewWindow);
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

export function pushHtmlPreviewToNewTab(
    innerBody: string,
    download?: DocumentDownloadAction,
    previewWindow?: DocumentPreviewWindow,
): void {
    const blob = new Blob([wrapDocumentPreviewHtmlDocument(innerBody, download)], {
        type: 'text/html;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    if (openPreviewInExistingWindow(previewWindow, url)) {
        scheduleBlobRevoke(url);
        if (download?.blobUrl) scheduleBlobRevoke(download.blobUrl, 30 * 60_000);
        return;
    }
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) {
        scheduleBlobRevoke(url);
        if (download?.blobUrl) scheduleBlobRevoke(download.blobUrl, 30 * 60_000);
    } else {
        URL.revokeObjectURL(url);
        if (download?.blobUrl) URL.revokeObjectURL(download.blobUrl);
    }
}

function pushPdfPreviewToNewTab(
    pdfBlobUrl: string,
    download: DocumentDownloadAction,
    previewWindow?: DocumentPreviewWindow,
): void {
    const blob = new Blob([wrapPdfPreviewHtmlDocument(pdfBlobUrl, download)], {
        type: 'text/html;charset=utf-8',
    });
    const shellUrl = URL.createObjectURL(blob);
    if (openPreviewInExistingWindow(previewWindow, shellUrl)) {
        scheduleBlobRevoke(shellUrl);
        scheduleBlobRevoke(pdfBlobUrl);
        return;
    }
    const opened = window.open(shellUrl, '_blank', 'noopener,noreferrer');
    if (opened) {
        scheduleBlobRevoke(shellUrl);
        scheduleBlobRevoke(pdfBlobUrl);
    } else {
        URL.revokeObjectURL(shellUrl);
        URL.revokeObjectURL(pdfBlobUrl);
    }
}

export function createDownloadActionFromBytes(
    arrayBuffer: ArrayBuffer,
    savedHref: string | null | undefined,
    file: File | null,
    options?: { prepareInPreviewTab?: boolean },
): DocumentDownloadAction {
    const filename = file?.name || savedHrefBasename(savedHref);
    const mime = file?.type || mimeTypeForSavedHref(savedHref) || 'application/octet-stream';
    if (options?.prepareInPreviewTab) {
        return {
            href: '#',
            filename,
            preparedInPreviewTab: true,
            previewSourceBase64: arrayBufferToBase64(arrayBuffer),
            previewSourceMime: mime,
        };
    }
    const blob = new Blob([arrayBuffer], { type: mime });
    // Always download from the bytes we already fetched. Linking to savedHref breaks when
    // list/detail APIs return expiring S3 presigned URLs, and API-hosted URLs need auth headers
    // that a plain <a download> cannot send.
    const blobUrl = URL.createObjectURL(blob);
    return {
        href: blobUrl,
        filename,
        blobUrl,
    };
}

function arrayBufferToBase64(arrayBuffer: ArrayBuffer): string {
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode(...chunk);
    }
    return btoa(binary);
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
    prepareDownloadInPreviewTab?: boolean;
    /** Override extension sniffing (e.g. HEAD Content-Type on extensionless S3 keys). */
    previewKind?: DocumentPreviewKind;
    /** Tab opened synchronously during the user click to avoid popup blockers. */
    previewWindow?: DocumentPreviewWindow;
}): Promise<void> {
    const savedHref = options.savedHref ?? null;
    const kind = options.previewKind ?? documentPreviewKind(options.file, savedHref);
    const previewWindow = options.previewWindow;

    if (kind === 'docx') {
        const arrayBuffer = await loadDocumentBytes(options);
        await renderDocxHtmlPreviewInNewTab(
            arrayBuffer,
            savedHref,
            options.file,
            options.prepareDownloadInPreviewTab,
            previewWindow,
        );
        return;
    }

    if (kind === 'txt') {
        const arrayBuffer = await loadDocumentBytes(options);
        const download = createDownloadActionFromBytes(arrayBuffer, savedHref, options.file, {
            prepareInPreviewTab: options.prepareDownloadInPreviewTab,
        });
        const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);
        pushHtmlPreviewToNewTab(`<pre>${escapeHtml(text)}</pre>`, download, previewWindow);
        return;
    }

    if (options.file) {
        const url = URL.createObjectURL(fileToPdfPreviewBlob(options.file));
        if (!openPreviewInExistingWindow(previewWindow, url)) {
            const opened = window.open(url, '_blank', 'noopener,noreferrer');
            if (!opened) URL.revokeObjectURL(url);
        }
        return;
    }

    if (kind === 'pdf') {
        const arrayBuffer = await loadDocumentBytes(options);
        const download = createDownloadActionFromBytes(arrayBuffer, savedHref, null, {
            prepareInPreviewTab: options.prepareDownloadInPreviewTab,
        });
        const pdfBlobUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: 'application/pdf' }));
        pushPdfPreviewToNewTab(pdfBlobUrl, download, previewWindow);
        return;
    }

    const link = requireResolvedDocumentLink({
        href: savedHref,
        absoluteUrl: options.savedAbsoluteUrl,
    });
    await openSavedDocumentInNewTab(link.absoluteUrl, savedHref, { previewWindow });
}

export async function openSavedDocumentInNewTab(
    absoluteUrl: string,
    savedHref?: string | null,
    options?: { previewWindow?: DocumentPreviewWindow },
): Promise<void> {
    const hrefForKind = savedHref ?? absoluteUrl;
    const kind = documentPreviewKind(null, hrefForKind);
    const previewWindow = options?.previewWindow;

    const openPreviewableExternalDocument = (previewKind?: DocumentPreviewKind) => {
        void openDocumentInNewTab({
            file: null,
            savedHref: hrefForKind,
            previewKind,
            previewWindow,
        }).catch(() => {
            if (!openPreviewInExistingWindow(previewWindow, absoluteUrl)) {
                window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
            }
        });
    };

    // Browsers cannot inline-render DOCX/TXT from presigned S3 URLs (they force download).
    // Preview in HTML first, with a toolbar link to download the original file.
    if (!isApiHostedUrl(absoluteUrl) && (kind === 'docx' || kind === 'txt')) {
        openPreviewableExternalDocument();
        return;
    }

    if (!isApiHostedUrl(absoluteUrl) && kind === 'other') {
        return (async () => {
            try {
                const res = await fetch(absoluteUrl, {
                    method: 'HEAD',
                    mode: 'cors',
                    credentials: 'omit',
                });
                if (res.ok) {
                    const contentType = res.headers.get('Content-Type')?.split(';')[0]?.trim() ?? '';
                    if (
                        contentType ===
                            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    ) {
                        openPreviewableExternalDocument('docx');
                        return;
                    }
                    if (contentType === 'text/plain') {
                        openPreviewableExternalDocument('txt');
                        return;
                    }
                }
            } catch {
                // Fall through to byte sniff.
            }
            try {
                const arrayBuffer = await fetchDocumentArrayBuffer(absoluteUrl);
                const sniffed = sniffKindFromArrayBuffer(arrayBuffer);
                if (sniffed === 'docx') {
                    await renderDocxHtmlPreviewInNewTab(arrayBuffer, hrefForKind, null, false, previewWindow);
                    return;
                }
                if (sniffed === 'pdf') {
                    const objectUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: 'application/pdf' }));
                    if (!openPreviewInExistingWindow(previewWindow, objectUrl)) {
                        const opened = window.open(objectUrl, '_blank', 'noopener,noreferrer');
                        if (opened) scheduleBlobRevoke(objectUrl);
                        else URL.revokeObjectURL(objectUrl);
                    } else {
                        scheduleBlobRevoke(objectUrl);
                    }
                    return;
                }
            } catch {
                // Fall through to direct open.
            }
            if (!openPreviewInExistingWindow(previewWindow, absoluteUrl)) {
                window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
            }
        })();
    }

    if (!isApiHostedUrl(absoluteUrl)) {
        if (!openPreviewInExistingWindow(previewWindow, absoluteUrl)) {
            window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        }
        return;
    }
    const token = typeof window !== 'undefined' ? window.localStorage.getItem('token') : null;
    if (!token) {
        if (!openPreviewInExistingWindow(previewWindow, absoluteUrl)) {
            window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        }
        return;
    }

    try {
        const res = await fetchDocumentResponse(absoluteUrl);
        const contentDisposition = res.headers.get('Content-Disposition');
        const headerType = res.headers.get('Content-Type')?.split(';')[0]?.trim();
        const arrayBuffer = await res.arrayBuffer();
        const filename = resolveSavedDocumentFilename(absoluteUrl, savedHref, contentDisposition);
        let blob = new Blob([arrayBuffer], {
            type: headerType && headerType !== 'application/octet-stream' ? headerType : undefined,
        });
        blob = await coercePdfBlobIfMagic(blob);
        if (
            headerType &&
            headerType !== 'application/octet-stream' &&
            (!blob.type || blob.type === 'application/octet-stream')
        ) {
            blob = new Blob([arrayBuffer], { type: headerType });
        } else {
            blob = blobWithReadableType(blob, filename || absoluteUrl);
        }

        let resolvedKind = documentPreviewKind(null, filename || savedHref || absoluteUrl);
        if (resolvedKind === 'other') {
            resolvedKind = previewKindFromContentType(headerType);
        }
        if (resolvedKind === 'other') {
            resolvedKind = sniffKindFromArrayBuffer(arrayBuffer);
        }
        if (resolvedKind === 'docx') {
            await renderDocxHtmlPreviewInNewTab(arrayBuffer, filename, null, false, previewWindow);
            return;
        }
        if (resolvedKind === 'txt') {
            const download = createDownloadActionFromBytes(arrayBuffer, filename, null);
            const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);
            pushHtmlPreviewToNewTab(`<pre>${escapeHtml(text)}</pre>`, download, previewWindow);
            return;
        }

        const objectUrl = URL.createObjectURL(blob);
        if (blob.type === 'application/pdf') {
            pushPdfPreviewToNewTab(
                objectUrl,
                { href: objectUrl, filename, blobUrl: objectUrl },
                previewWindow,
            );
            return;
        }
        if (!openPreviewInExistingWindow(previewWindow, objectUrl)) {
            const opened = window.open(objectUrl, '_blank', 'noopener,noreferrer');
            if (!opened) {
                URL.revokeObjectURL(objectUrl);
                window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
            } else {
                scheduleBlobRevoke(objectUrl);
            }
        } else {
            scheduleBlobRevoke(objectUrl);
        }
    } catch (err) {
        throw err;
    }
}
