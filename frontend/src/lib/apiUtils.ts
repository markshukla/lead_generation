/**
 * API response utilities for backend envelope format:
 * Success: { success: true, data: T }
 * Error:   { success: false, error: { code: string, message: string } }
 */

export function getApiError(err: unknown): string {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (obj.error && typeof obj.error === 'object' && obj.error !== null) {
      const msg = (obj.error as Record<string, unknown>).message;
      if (typeof msg === 'string') return msg;
      if (msg && typeof msg === 'object' && !Array.isArray(msg)) {
        const parts: string[] = [];
        for (const [field, val] of Object.entries(msg)) {
          const arr = Array.isArray(val) ? val : [val];
          parts.push(`${field}: ${arr.map(String).join(', ')}`);
        }
        if (parts.length) return parts.join('; ');
      }
    }
    if (typeof obj.detail === 'string') return obj.detail;
    if (typeof obj.message === 'string') return obj.message;
  }
  return 'An unexpected error occurred.';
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
