/**
 * API response utilities for backend envelope format:
 * Success: { success: true, data: T }
 * Error:   { success: false, error: { code: string, message: string } }
 */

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
  response?: { status?: number; data?: unknown };
  request?: unknown;
};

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
  return "Can't connect to the server. If you're developing locally, make sure the API is running, then try again.";
}

/**
 * Map failed API calls to a short message. Prefer this over raw errors in UI.
 * Handles: backend down / network, timeouts, and JSON error envelopes.
 */
export function getApiError(err: unknown): string {
  if (isUnreachableOrNetworkError(err)) {
    return unreachableMessage();
  }

  const e = err as LooseHttpError;
  if (e.response) {
    const status = e.response.status;
    if (status === 502 || status === 503 || status === 504) {
      return 'The service is temporarily unavailable. Please try again in a moment.';
    }
    if (status === 0) {
      return unreachableMessage();
    }
  }

  const data = e?.response?.data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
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
  if (typeof e.message === 'string' && e.message && e.message !== 'Error') {
    if (!e.response) {
      if (/timeout/i.test(e.message)) {
        return 'The request timed out. Check your connection and try again.';
      }
    }
  }
  return 'An unexpected error occurred. Please try again.';
}

export function unwrapData<T>(response: { success?: boolean; data?: T } | T): T | null {
  if (response && typeof response === 'object' && 'success' in response && 'data' in response) {
    return (response as { success: boolean; data: T }).data ?? null;
  }
  return (response as T) ?? null;
}

/**
 * Unwrap backend `{ success, data }` (or legacy flat JSON) and require a defined `data` payload.
 * Use in API service methods so pages never handle envelopes.
 */
export function unwrapApiResponse<T>(responseData: unknown): T {
  const data = unwrapData<T>(responseData as T | { success?: boolean; data?: T });
  if (data == null) {
    throw new Error('Invalid API response format.');
  }
  return data;
}
