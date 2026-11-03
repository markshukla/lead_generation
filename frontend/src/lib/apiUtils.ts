import { resumeUploadTooLargeApiMessage } from '@/modules/candidates/utils/resumeUploadValidation';

/**
 * API response utilities for backend envelope format:
 * Success: { success: true, data: T }
 * Error:   { success: false, error: { code: string, message: string } }
 */

/** Matches backend `PERMISSION_DENIED_USER_MESSAGE` for RBAC denials. */
export const PERMISSION_DENIED_USER_MESSAGE =
  "You don't have permission to perform this action.";

/**
 * Flat field errors from `{ success, error: { fields: { field: message } } }` API envelope.
 */
export function extractValidationFieldErrors(data: unknown): Record<string, string> {
  if (!data || typeof data !== 'object') return {};
  const obj = data as Record<string, unknown>;
  const err = obj.error;
  if (!err || typeof err !== 'object' || err === null) return {};
  const fields = (err as Record<string, unknown>).fields;
  if (!fields || typeof fields !== 'object' || fields === null) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

type LooseHttpError = {
  code?: string;
  message?: string;
  status?: number;
  responseData?: unknown;
  response?: { status?: number; data?: unknown };
  request?: unknown;
};

/** Thrown when an authenticated document fetch returns a non-OK HTTP status. */
export class DocumentFetchError extends Error {
  readonly status: number;
  readonly responseData?: unknown;

  constructor(message: string, status: number, responseData?: unknown) {
    super(message);
    this.name = 'DocumentFetchError';
    this.status = status;
    this.responseData = responseData;
  }
}

export function extractApiErrorMessage(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const obj = data as Record<string, unknown>;

  if (obj.error && typeof obj.error === 'object' && obj.error !== null) {
    const msg = (obj.error as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg.trim()) return msg.trim();
  }
  if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail.trim();
  if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  return undefined;
}

export type PreviewFetchErrorOptions = {
  /** UI label, e.g. "job description" or "resume". Defaults to "document". */
  resourceName?: string;
};

/**
 * User-facing message for document preview/download fetch failures (fetch API).
 * Maps HTTP status codes and reads backend `{ success, error: { message } }` when present.
 */
export function getDocumentPreviewErrorMessage(
  err: unknown,
  options?: PreviewFetchErrorOptions,
): string {
  const resource = options?.resourceName?.trim() || 'document';

  if (isAbortError(err)) {
    return 'Request cancelled.';
  }

  if (isUnreachableOrNetworkError(err)) {
    return 'Unable to connect to the server.';
  }

  const status =
    err instanceof DocumentFetchError
      ? err.status
      : typeof (err as LooseHttpError)?.status === 'number'
        ? (err as LooseHttpError).status
        : (err as LooseHttpError)?.response?.status;

  const data =
    err instanceof DocumentFetchError
      ? err.responseData
      : (err as LooseHttpError)?.responseData ?? (err as LooseHttpError)?.response?.data;

  if (status === 401) {
    return 'Please sign in again.';
  }
  if (status === 403) {
    return extractApiErrorMessage(data) ?? PERMISSION_DENIED_USER_MESSAGE;
  }
  if (status === 404) {
    return extractApiErrorMessage(data) ?? `This ${resource} could not be found.`;
  }
  if (status === 503) {
    const storageMessage = storageConfigurationUserMessage(data);
    if (storageMessage) return storageMessage;
  }
  if (status === 500) {
    return `Unable to open the ${resource}. Please try again later.`;
  }
  if (typeof status === 'number' && status >= 502 && status <= 504) {
    return 'The service is temporarily unavailable. Please try again in a moment.';
  }
  if (typeof status === 'number' && status >= 500) {
    return `Unable to open the ${resource}. Please try again later.`;
  }

  const backendMessage = extractApiErrorMessage(data);
  if (backendMessage) {
    return backendMessage;
  }

  if (err instanceof Error && err.message && err.message !== 'fetch failed') {
    return err.message;
  }

  return `Unable to open the ${resource}. Please try again later.`;
}

/** Programmatic API error code when email provider env is not configured. */
export const EMAIL_NOT_CONFIGURED_ERROR_CODE = 'EMAIL_NOT_CONFIGURED';

/** Programmatic API error code when S3 / file storage is misconfigured. */
export const S3_CONFIGURATION_ERROR_CODE = 'S3_CONFIGURATION_ERROR';

/** User-facing text only — no config/provider details. */
export const EMAIL_NOT_CONFIGURED_USER_MESSAGE = 'The service is temporarily unavailable.';

export const S3_CONFIGURATION_DEFAULT_USER_MESSAGE =
  'Resume upload failed because file storage is unavailable. Check your S3 configuration or disable S3 for local development.';

function extractApiErrorCode(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const error = (data as Record<string, unknown>).error;
  if (!error || typeof error !== 'object' || error === null) return undefined;
  const code = (error as Record<string, unknown>).code;
  return typeof code === 'string' ? code : undefined;
}

function emailNotConfiguredUserMessage(data: unknown): string | undefined {
  return extractApiErrorCode(data) === EMAIL_NOT_CONFIGURED_ERROR_CODE
    ? EMAIL_NOT_CONFIGURED_USER_MESSAGE
    : undefined;
}

function storageConfigurationUserMessage(data: unknown): string | undefined {
  if (extractApiErrorCode(data) !== S3_CONFIGURATION_ERROR_CODE) return undefined;
  return extractApiErrorMessage(data) ?? S3_CONFIGURATION_DEFAULT_USER_MESSAGE;
}

export function isStorageConfigurationApiError(err: unknown): boolean {
  const data = (err as LooseHttpError)?.response?.data;
  return extractApiErrorCode(data) === S3_CONFIGURATION_ERROR_CODE;
}

/**
 * True when the request never got an HTTP response (server down, DNS, offline, CORS, etc.).
 */
function isUnreachableOrNetworkError(err: unknown): boolean {
  if (err == null) return false;
  if (err instanceof TypeError) {
    const m = err.message || '';
    if (/failed to fetch|load failed|networkerror|aborted/i.test(m)) {
      return true;
    }
  }
  const e = err as LooseHttpError;
  if (e.response != null) return false;
  if (e.request != null) return true;
  if (e.code === 'ECONNREFUSED' || e.code === 'ERR_NETWORK' || e.code === 'ENOTFOUND' || e.code === 'ETIMEDOUT') {
    return true;
  }
  if (e.code === 'ECONNABORTED') return true;
  const msg = typeof e.message === 'string' ? e.message : '';
  if (msg === 'Network Error' || /network error/i.test(msg)) {
    return true;
  }
  return false;
}

/**
 * User-facing text for connection problems (no response from API).
 */
function unreachableMessage(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return "Can't reach the API. Confirm the backend is running on this server and the app was built with the correct API URL, then try again.";
    }
  } else if (process.env.NEXT_PUBLIC_APP_ENV === 'production') {
    return "Can't reach the API server. Check deployment and NEXT_PUBLIC_API_URL, then try again.";
  }
  return "Can't connect to the server. If you're developing locally, make sure the Server is running, then try again.";
}

function isTimeoutError(err: unknown): boolean {
  const e = err as LooseHttpError;
  if (e?.code === 'ECONNABORTED') return true;
  const msg = typeof e?.message === 'string' ? e.message : '';
  return /timeout/i.test(msg);
}

/**
 * Map failed API calls to a short message. Prefer this over raw errors in UI.
 * Handles: backend down / network, timeouts, and JSON error envelopes.
 */
export function getApiError(err: unknown): string {
  if (isAbortError(err)) {
    return 'Request cancelled.';
  }

  if (isTimeoutError(err)) {
    return 'The request timed out. Please try again.';
  }

  const e = err as LooseHttpError;

  if (e.response?.status === 401) {
    return 'Your session expired. Please log out and sign in again.';
  }

  if (e.response?.status === 403) {
    return extractApiErrorMessage(e.response.data) ?? PERMISSION_DENIED_USER_MESSAGE;
  }

  if (isUnreachableOrNetworkError(err)) {
    return unreachableMessage();
  }

  if (e.response) {
    const status = e.response.status;
    const storageMessage = storageConfigurationUserMessage(e.response.data);
    if (storageMessage) {
      return storageMessage;
    }
    const configuredMessage = emailNotConfiguredUserMessage(e.response.data);
    if (configuredMessage) {
      return configuredMessage;
    }
    if (typeof status === 'number') {
      if (status === 413) {
        return resumeUploadTooLargeApiMessage();
      }
      if (status === 502 || status === 503 || status === 504) {
        return 'The service is temporarily unavailable. Please try again in a moment.';
      }
      if (status >= 500) {
        return 'The server could not save this change. Please try again.';
      }
      if (status === 0) {
        return unreachableMessage();
      }
    }
  }

  const data = e?.response?.data;
  if (typeof data === 'string' && /request entity too large|payload too large|content too large/i.test(data)) {
    return resumeUploadTooLargeApiMessage();
  }
  if (data && typeof data === 'object') {
    const fieldErrors = extractValidationFieldErrors(data);
    const fieldMessages = Object.values(fieldErrors).filter(Boolean);
    if (fieldMessages.length === 1) return fieldMessages[0];
    if (fieldMessages.length > 1) return fieldMessages.join('; ');

    const envelopeMessage = extractApiErrorMessage(data);
    if (envelopeMessage) return envelopeMessage;

    const obj = data as Record<string, unknown>;
    const drfFieldMessages: string[] = [];
    for (const [field, val] of Object.entries(obj)) {
      if (field === 'error' || field === 'detail' || field === 'message' || field === 'success') continue;
      if (Array.isArray(val) && val.length > 0) {
        drfFieldMessages.push(`${field}: ${val.map(String).join(', ')}`);
      } else if (typeof val === 'string' && val.trim()) {
        drfFieldMessages.push(`${field}: ${val}`);
      }
    }
    if (drfFieldMessages.length === 1) return drfFieldMessages[0].replace(/^[^:]+:\s*/, '');
    if (drfFieldMessages.length > 1) return drfFieldMessages.join('; ');

    if (obj.error && typeof obj.error === 'object' && obj.error !== null) {
      const inner = obj.error as Record<string, unknown>;
      const msg = inner.message;
      if (typeof msg === 'string' && msg.trim()) return msg;
      if (msg && typeof msg === 'object' && !Array.isArray(msg)) {
        const parts: string[] = [];
        for (const [field, val] of Object.entries(msg)) {
          const arr = Array.isArray(val) ? val : [val];
          parts.push(`${field}: ${arr.map(String).join(', ')}`);
        }
        if (parts.length) return parts.join('; ');
      }
    }
    if (typeof obj.detail === 'string' && obj.detail) return obj.detail;
    if (typeof obj.message === 'string' && obj.message) return obj.message;
  }
  if (e.response?.status && e.response.status >= 500) {
    return 'The server could not save this change. Please try again.';
  }
  return 'An unexpected error occurred. Please try again.';
}

/** True when a fetch/axios call was aborted via AbortSignal (user cancelled). */
export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: string; message?: string };
  return (
    e.name === 'AbortError' ||
    e.name === 'CanceledError' ||
    e.code === 'ERR_CANCELED' ||
    (typeof e.message === 'string' && /aborted|cancel/i.test(e.message))
  );
}

/**
 * Map an API validation error to form `errors` state: per-field strings plus optional `general` banner.
 * Avoids duplicating a single field's message in both the banner and the field row.
 */
export function buildFormErrorsFromApiError(err: unknown, fallbackMessage: string): Record<string, string> {
  const data = (err as LooseHttpError)?.response?.data;
  const fieldErrs = extractValidationFieldErrors(data);
  const summary = getApiError(err) || fallbackMessage;

  if (Object.keys(fieldErrs).length === 0) {
    return { general: summary };
  }

  const generalField = fieldErrs.general;
  const specific = { ...fieldErrs };
  delete specific.general;
  const specificKeys = Object.keys(specific);

  const out: Record<string, string> = { ...fieldErrs };

  if (generalField) {
    out.general = generalField;
  } else if (specificKeys.length > 1) {
    out.general = summary;
  }

  return out;
}

export function unwrapData<T>(response: { success?: boolean; data?: T } | T): T | null {
  if (response && typeof response === 'object' && 'success' in response && 'data' in response) {
    return (response as { success: boolean; data: T }).data ?? null;
  }
  return (response as T) ?? null;
}

/**
 * Unwrap backend `{ success, data }` (or legacy flat JSON).
 * Void endpoints (e.g. DELETE) may return `{ success: true, data: null }` — that is valid.
 */
export function unwrapApiResponse<T>(responseData: unknown): T {
  const envelope = responseData as { success?: boolean; data?: T };
  if (
    envelope &&
    typeof envelope === 'object' &&
    envelope.success === true &&
    'data' in envelope
  ) {
    return envelope.data as T;
  }

  const data = unwrapData<T>(responseData as T | { success?: boolean; data?: T });
  if (data == null) {
    throw new Error('Invalid API response format.');
  }
  return data;
}
