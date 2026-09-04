import {
    DocumentFetchError,
    getDocumentPreviewErrorMessage,
} from '@/lib/apiUtils';
import { toast } from 'sonner';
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

const PREVIEW_DOWNLOAD_STATUS_MARKUP =
    '<span id="doc-download-status" class="doc-download-status" hidden></span>';

const PREVIEW_DOWNLOAD_STATUS_STYLES = `
      .doc-download-status{font-size:12px;font-weight:600;margin-left:auto;white-space:nowrap}
      .doc-download-status[data-state="loading"]{color:#6b7280}
      .doc-download-status[data-state="success"]{color:#15803d}
      .doc-download-status[data-state="error"]{color:#b91c1c}`;

const PREVIEW_DOWNLOAD_STATUS_INLINE_HELPER = String.raw`
  function setDownloadStatus(state, message) {
    const el = document.getElementById('doc-download-status');
    if (!el) return;
    if (!message) {
      el.textContent = '';
      el.removeAttribute('data-state');
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = message;
    el.setAttribute('data-state', state);
  }
  function reportDownloadStart() {
    setDownloadStatus('loading', 'Downloading...');
  }
  function reportDownloadSuccess(confirmed) {
    setDownloadStatus(
      'success',
      confirmed ? 'Download successful' : 'Download started successfully',
    );
  }
  function reportDownloadError() {
    setDownloadStatus('error', 'Download failed');
  }
  function clearDownloadStatus() {
    setDownloadStatus('', '');
  }`;

function buildDownloadToolbarMarkup(download: DocumentDownloadAction): string {
    const safeName = escapeHtml(download.filename);
    const safeUrl = escapeHtml(download.href);
    if (download.preparedInPreviewTab && download.previewSourceBase64 && download.previewSourceMime) {
        return `<div class="doc-toolbar"><a class="doc-download" href="#" download="${safeName}" data-download-filename="${safeName}" data-download-mime="${escapeHtml(download.previewSourceMime)}" data-download-bytes="${download.previewSourceBase64}">Download original file</a><span class="doc-filename">${safeName}</span>${PREVIEW_DOWNLOAD_STATUS_MARKUP}</div>`;
    }
    return `<div class="doc-toolbar"><a class="doc-download" href="${safeUrl}" download="${safeName}">Download original file</a><span class="doc-filename">${safeName}</span></div>`;
}

function buildDownloadToolbarScript(feedbackChannelName: string): string {
    const channelJson = JSON.stringify(feedbackChannelName);
    const source = String.raw`(() => {
${PREVIEW_DOWNLOAD_STATUS_INLINE_HELPER}
  const feedbackChannel = new BroadcastChannel(${channelJson});
  let isSaving = false;
  function postDownloadStart() {
    reportDownloadStart();
    feedbackChannel.postMessage({ type: 'download-start' });
  }
  function postDownloadCancelled() {
    clearDownloadStatus();
    feedbackChannel.postMessage({ type: 'download-cancelled' });
  }
  function postDownloadSuccess(filename, confirmed) {
    reportDownloadSuccess(confirmed);
    feedbackChannel.postMessage({ type: 'download-success', filename, confirmed: !!confirmed });
  }
  function postDownloadError() {
    reportDownloadError();
    feedbackChannel.postMessage({ type: 'download-error' });
  }
  async function savePreparedFile(anchor) {
    if (isSaving) return;
    const base64 = anchor.dataset.downloadBytes;
    const mime = anchor.dataset.downloadMime;
    const filename = anchor.dataset.downloadFilename || 'document';
    if (!base64 || !mime) {
      postDownloadError();
      return;
    }
    isSaving = true;
    anchor.setAttribute('aria-disabled', 'true');
    anchor.style.pointerEvents = 'none';
    anchor.style.opacity = '0.6';
    postDownloadStart();
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      if (bytes.length === 0) {
        postDownloadError();
        return;
      }
      const blob = new Blob([bytes], { type: mime });
      if (typeof window.showSaveFilePicker === 'function') {
        try {
          const ext = filename.includes('.') ? filename.slice(filename.lastIndexOf('.')) : '';
          const handle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: ext ? [{ description: 'File', accept: { [mime]: [ext] } }] : undefined,
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          postDownloadSuccess(filename, true);
          return;
        } catch (error) {
          if (error && error.name === 'AbortError') {
            postDownloadCancelled();
            return;
          }
          postDownloadError();
          return;
        }
      }
      const downloadUrl = URL.createObjectURL(blob);
      const temp = document.createElement('a');
      temp.href = downloadUrl;
      temp.download = filename;
      temp.style.display = 'none';
      document.body.appendChild(temp);
      temp.click();
      temp.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      postDownloadSuccess(filename, false);
    } catch (_error) {
      postDownloadError();
    } finally {
      isSaving = false;
      anchor.removeAttribute('aria-disabled');
      anchor.style.pointerEvents = '';
      anchor.style.opacity = '';
    }
  }
  const anchor = document.querySelector('.doc-download');
  if (!(anchor instanceof HTMLAnchorElement)) return;
  anchor.addEventListener('click', (event) => {
    event.preventDefault();
    void savePreparedFile(anchor);
  });
})();`;
    return `<script>${source}</script>`;
}

const DOCUMENT_PREVIEW_BASE_STYLES = `
      body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.55;padding:0;margin:0;color:#111827;background:#fff}
      .doc-toolbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:12px;padding:10px 16px;background:#f9fafb;border-bottom:1px solid #e5e7eb}
      .doc-download{display:inline-flex;align-items:center;padding:6px 12px;border-radius:8px;background:#7c3aed;color:#fff!important;font-size:13px;font-weight:600;text-decoration:none}
      .doc-download:hover{background:#6d28d9}
      .doc-download[aria-disabled="true"]{opacity:0.6;pointer-events:none}
      .doc-filename{font-size:12px;color:#6b7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .doc-content{padding:1rem 1.25rem;max-width:52rem;margin:0 auto}
      table{border-collapse:collapse;width:100%;margin:1rem 0;font-size:0.925rem}
      td,th{border:1px solid #e5e7eb;padding:.4rem .55rem;vertical-align:top}
      img{max-width:100%;height:auto}
      pre{white-space:pre-wrap;word-break:break-word;margin:0;font-size:0.9rem}
      .doc-pdf-frame{display:block;width:100%;height:calc(100vh - 49px);border:0}${PREVIEW_DOWNLOAD_STATUS_STYLES}
`;

export function wrapDocumentPreviewHtmlDocument(
    innerBody: string,
    download?: DocumentDownloadAction,
    feedbackChannelName?: string,
): string {
    const safeInnerBody = sanitizeRichHtml(innerBody);
    const toolbar = download ? buildDownloadToolbarMarkup(download) : '';
    const script =
        download?.preparedInPreviewTab && feedbackChannelName
            ? buildDownloadToolbarScript(feedbackChannelName)
            : '';
    return buildHtmlDocument({
        title: download?.filename ?? 'Document preview',
        bodyHtml: `${toolbar}${script}<div class="doc-content">${safeInnerBody}</div>`,
        styles: DOCUMENT_PREVIEW_BASE_STYLES,
    });
}

const PDF_JS_CDN_VERSION = '3.11.174';
const PDF_JS_SCRIPT = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDF_JS_CDN_VERSION}/pdf.min.js`;
const PDF_JS_WORKER = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDF_JS_CDN_VERSION}/pdf.worker.min.js`;

const PDF_PREVIEW_SHELL_STYLES = `
      body{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;line-height:1.55;padding:0;margin:0;color:#111827;background:#fff}
      .doc-toolbar{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:12px;padding:10px 16px;background:#f9fafb;border-bottom:1px solid #e5e7eb}
      .doc-download{display:inline-flex;align-items:center;padding:6px 12px;border-radius:8px;background:#7c3aed;color:#fff!important;font-size:13px;font-weight:600;text-decoration:none;border:0;cursor:pointer}
      .doc-download:hover{background:#6d28d9}
      .doc-download:disabled{opacity:0.6;cursor:not-allowed}
      .doc-filename{font-size:12px;color:#6b7280;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #pdf-pages{display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px;background:#f3f4f6}
      #pdf-pages canvas{max-width:100%;height:auto;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.12)}
      #pdf-status{padding:24px;text-align:center;color:#6b7280}${PREVIEW_DOWNLOAD_STATUS_STYLES}
`;

const PREVIEW_CHANNEL_LIFETIME_MS = 30 * 60_000;

function createPdfPreviewChannelName(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `doc-preview-${crypto.randomUUID()}`;
    }
    return `doc-preview-${Date.now()}`;
}

function attachPreviewChannelListener(
    channelName: string,
    options?: { arrayBuffer?: ArrayBuffer; filename?: string },
): void {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(channelName);
    let payloadSent = false;
    let activeDownloadToastId: string | number | undefined;

    const onMessage = (event: MessageEvent) => {
        const data = event.data;
        if (!data?.type) return;

        if (data.type === 'ready' && !payloadSent && options?.arrayBuffer) {
            payloadSent = true;
            channel.postMessage({
                type: 'payload',
                filename: options.filename ?? 'document',
                bytes: options.arrayBuffer.slice(0),
            });
            return;
        }

        if (data.type === 'download-start') {
            activeDownloadToastId = toast.loading('Downloading...');
            return;
        }

        if (data.type === 'download-cancelled') {
            if (activeDownloadToastId !== undefined) {
                toast.dismiss(activeDownloadToastId);
                activeDownloadToastId = undefined;
            }
            return;
        }

        if (data.type === 'download-success') {
            if (data.confirmed) {
                toast.success('Download successful', { id: activeDownloadToastId });
            } else {
                toast.success('Download started successfully', { id: activeDownloadToastId });
            }
            activeDownloadToastId = undefined;
            return;
        }

        if (data.type === 'download-error') {
            toast.error('Download failed', {
                id: activeDownloadToastId,
                description: 'Please try again.',
            });
            activeDownloadToastId = undefined;
        }
    };

    channel.addEventListener('message', onMessage);
    window.setTimeout(() => {
        channel.removeEventListener('message', onMessage);
        channel.close();
    }, PREVIEW_CHANNEL_LIFETIME_MS);
}

function buildPdfPreviewShellDocument(channelName: string, filename: string): string {
    const channelJson = JSON.stringify(channelName);
    const filenameJson = JSON.stringify(filename);
    const script = String.raw`(() => {
${PREVIEW_DOWNLOAD_STATUS_INLINE_HELPER}
  const channelName = ${channelJson};
  let filename = ${filenameJson};
  let pdfBytes = null;
  let downloadBytes = null;
  const saveBtn = document.getElementById('doc-save-btn');
  const statusEl = document.getElementById('pdf-status');
  const pagesEl = document.getElementById('pdf-pages');
  let channel = null;
  let isSaving = false;

  function setSaveEnabled(enabled) {
    if (!saveBtn) return;
    saveBtn.disabled = !enabled || isSaving;
  }

  function postDownloadStart() {
    reportDownloadStart();
    channel?.postMessage({ type: 'download-start' });
  }

  function postDownloadCancelled() {
    clearDownloadStatus();
    channel?.postMessage({ type: 'download-cancelled' });
  }

  function postDownloadSuccess(name, confirmed) {
    reportDownloadSuccess(confirmed);
    channel?.postMessage({ type: 'download-success', filename: name, confirmed: !!confirmed });
  }

  function postDownloadError() {
    reportDownloadError();
    channel?.postMessage({ type: 'download-error' });
  }

  async function saveFile() {
    if (isSaving) return;
    if (!downloadBytes || downloadBytes.byteLength === 0) {
      postDownloadError();
      return;
    }
    isSaving = true;
    setSaveEnabled(false);
    postDownloadStart();
    const blob = new Blob([downloadBytes], { type: 'application/pdf' });
    try {
      if (typeof window.showSaveFilePicker === 'function') {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          postDownloadSuccess(filename, true);
          return;
        } catch (error) {
          if (error && error.name === 'AbortError') {
            postDownloadCancelled();
            return;
          }
          postDownloadError();
          return;
        }
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      postDownloadSuccess(filename, false);
    } catch (_error) {
      postDownloadError();
    } finally {
      isSaving = false;
      setSaveEnabled(true);
    }
  }

  setSaveEnabled(false);
  saveBtn.addEventListener('click', () => { void saveFile(); });
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void saveFile();
    }
  });

  if (typeof BroadcastChannel === 'undefined') {
    if (statusEl) statusEl.textContent = 'Preview unavailable in this browser.';
    return;
  }

  channel = new BroadcastChannel(channelName);
  channel.postMessage({ type: 'ready' });
  channel.onmessage = async (event) => {
    if (event.data?.type !== 'payload') return;
    filename = event.data.filename || filename;
    pdfBytes = event.data.bytes;
    downloadBytes = pdfBytes.slice(0);
    document.title = filename;
    const nameEl = document.querySelector('.doc-filename');
    if (nameEl) nameEl.textContent = filename;
    if (statusEl) statusEl.textContent = 'Loading preview…';
    setSaveEnabled(true);
    try {
      const pdfjsLib = window.pdfjsLib;
      if (!pdfjsLib) throw new Error('PDF.js failed to load');
      pdfjsLib.GlobalWorkerOptions.workerSrc = ${JSON.stringify(PDF_JS_WORKER)};
      const pdf = await pdfjsLib.getDocument({ data: pdfBytes }).promise;
      if (statusEl) statusEl.remove();
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.25 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        pagesEl.appendChild(canvas);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      }
    } catch (_error) {
      if (statusEl) statusEl.textContent = 'Could not render preview. Use Download to save the file.';
    }
  };
})();`;

    return buildHtmlDocument({
        title: filename,
        styles: PDF_PREVIEW_SHELL_STYLES,
        bodyHtml: `<div class="doc-toolbar"><button type="button" class="doc-download" id="doc-save-btn" disabled>Download original file</button><span class="doc-filename">${escapeHtml(filename)}</span>${PREVIEW_DOWNLOAD_STATUS_MARKUP}</div><div id="pdf-status">Loading preview…</div><div id="pdf-pages"></div><script src="${PDF_JS_SCRIPT}"><\/script><script>${script}<\/script>`,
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

export function resolveSavedDocumentFilename(
    absoluteUrl: string,
    savedHref: string | null | undefined,
    contentDisposition: string | null,
): string {
    const fromHeader = filenameFromContentDisposition(contentDisposition);
    if (fromHeader) return fromHeader;
    if (savedHref?.trim()) {
        return savedHrefBasename(savedHref);
    }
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
    filename: string,
    file: File | null,
    prepareDownloadInPreviewTab = false,
    previewWindow?: DocumentPreviewWindow,
): Promise<void> {
    const download = createDownloadActionFromBytes(arrayBuffer, null, file, {
        prepareInPreviewTab: prepareDownloadInPreviewTab,
        filename,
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

type PreviewDocumentPayload = {
    arrayBuffer: ArrayBuffer;
    filename: string;
    contentType: string | null;
};

function shouldPrepareDownloadInPreviewTab(options: {
    prepareDownloadInPreviewTab?: boolean;
    savedAbsoluteUrl?: string;
}): boolean {
    const url = options.savedAbsoluteUrl?.trim();
    if (url && isApiHostedDocumentUrl(url)) {
        return true;
    }
    return options.prepareDownloadInPreviewTab ?? false;
}

async function loadPreviewDocumentPayload(options: {
    file: File | null;
    savedHref?: string | null;
    savedAbsoluteUrl?: string;
}): Promise<PreviewDocumentPayload> {
    if (options.file) {
        return {
            arrayBuffer: await options.file.arrayBuffer(),
            filename: options.file.name,
            contentType: options.file.type || null,
        };
    }
    const link = resolveDocumentLink({
        href: options.savedHref,
        absoluteUrl: options.savedAbsoluteUrl,
    });
    if (!link) {
        throw new Error('No document to preview');
    }
    const res = await fetchDocumentResponse(link.absoluteUrl);
    const contentDisposition = res.headers.get('Content-Disposition');
    const filename = resolveSavedDocumentFilename(
        link.absoluteUrl,
        options.savedHref ?? null,
        contentDisposition,
    );
    const contentType = res.headers.get('Content-Type')?.split(';')[0]?.trim() ?? null;
    const arrayBuffer = await res.arrayBuffer();
    return { arrayBuffer, filename, contentType };
}

export function pushHtmlPreviewToNewTab(
    innerBody: string,
    download?: DocumentDownloadAction,
    previewWindow?: DocumentPreviewWindow,
): void {
    const feedbackChannelName =
        download?.preparedInPreviewTab ? createPdfPreviewChannelName() : undefined;
    if (feedbackChannelName) {
        attachPreviewChannelListener(feedbackChannelName);
    }
    const blob = new Blob(
        [wrapDocumentPreviewHtmlDocument(innerBody, download, feedbackChannelName)],
        {
            type: 'text/html;charset=utf-8',
        },
    );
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
    arrayBuffer: ArrayBuffer,
    filename: string,
    previewWindow?: DocumentPreviewWindow,
): void {
    const channelName = createPdfPreviewChannelName();
    attachPreviewChannelListener(channelName, { arrayBuffer, filename });
    const blob = new Blob([buildPdfPreviewShellDocument(channelName, filename)], {
        type: 'text/html;charset=utf-8',
    });
    const shellUrl = URL.createObjectURL(blob);
    if (openPreviewInExistingWindow(previewWindow, shellUrl)) {
        scheduleBlobRevoke(shellUrl);
        return;
    }
    const opened = window.open(shellUrl, '_blank', 'noopener,noreferrer');
    if (opened) {
        scheduleBlobRevoke(shellUrl);
    } else {
        URL.revokeObjectURL(shellUrl);
    }
}

export function createDownloadActionFromBytes(
    arrayBuffer: ArrayBuffer,
    savedHref: string | null | undefined,
    file: File | null,
    options?: { prepareInPreviewTab?: boolean; filename?: string },
): DocumentDownloadAction {
    const filename =
        options?.filename || file?.name || savedHrefBasename(savedHref);
    const mime =
        file?.type ||
        (options?.filename ? extensionMime(options.filename) : undefined) ||
        mimeTypeForSavedHref(savedHref) ||
        'application/octet-stream';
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
    const prepareDownload = shouldPrepareDownloadInPreviewTab(options);

    if (kind === 'docx') {
        const payload = await loadPreviewDocumentPayload(options);
        await renderDocxHtmlPreviewInNewTab(
            payload.arrayBuffer,
            payload.filename,
            options.file,
            prepareDownload,
            previewWindow,
        );
        return;
    }

    if (kind === 'txt') {
        const payload = await loadPreviewDocumentPayload(options);
        const download = createDownloadActionFromBytes(payload.arrayBuffer, savedHref, options.file, {
            prepareInPreviewTab: prepareDownload,
            filename: payload.filename,
        });
        const text = new TextDecoder('utf-8', { fatal: false }).decode(payload.arrayBuffer);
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
        const payload = await loadPreviewDocumentPayload(options);
        pushPdfPreviewToNewTab(payload.arrayBuffer, payload.filename, previewWindow);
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
                    await renderDocxHtmlPreviewInNewTab(
                        arrayBuffer,
                        savedHrefBasename(hrefForKind),
                        null,
                        false,
                        previewWindow,
                    );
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
            await renderDocxHtmlPreviewInNewTab(arrayBuffer, filename, null, true, previewWindow);
            return;
        }
        if (resolvedKind === 'txt') {
            const download = createDownloadActionFromBytes(arrayBuffer, null, null, {
                filename,
                prepareInPreviewTab: true,
            });
            const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuffer);
            pushHtmlPreviewToNewTab(`<pre>${escapeHtml(text)}</pre>`, download, previewWindow);
            return;
        }

        const objectUrl = URL.createObjectURL(blob);
        if (blob.type === 'application/pdf') {
            pushPdfPreviewToNewTab(arrayBuffer, filename, previewWindow);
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
