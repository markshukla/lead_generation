const REQUEST_KEY_MAX_LENGTH = 64;

function uuidFromRandomBytes(bytes: Uint8Array): string {
    const normalized = bytes.slice();
    normalized[6] = (normalized[6] & 0x0f) | 0x40;
    normalized[8] = (normalized[8] & 0x3f) | 0x80;
    const hex = Array.from(normalized, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function fallbackRequestKey(): string {
    const cryptoObj = globalThis.crypto;
    if (typeof cryptoObj?.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        cryptoObj.getRandomValues(bytes);
        return uuidFromRandomBytes(bytes);
    }

    return `req-${Date.now()}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Generates a client-side idempotency key for bulk email sends and other UI keys.
 * Uses crypto.randomUUID in secure contexts; falls back to getRandomValues elsewhere (e.g. HTTP).
 */
export function generateRequestKey(): string {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
    }
    const key = fallbackRequestKey();
    return key.length <= REQUEST_KEY_MAX_LENGTH ? key : key.slice(0, REQUEST_KEY_MAX_LENGTH);
}
