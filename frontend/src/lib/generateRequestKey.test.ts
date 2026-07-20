import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateRequestKey } from './generateRequestKey';

const UUID_V4_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('generateRequestKey', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('uses crypto.randomUUID when available', () => {
        const randomUUID = vi.fn(() => '11111111-2222-4333-8444-555555555555');
        vi.stubGlobal('crypto', { randomUUID, getRandomValues: vi.fn() });

        expect(generateRequestKey()).toBe('11111111-2222-4333-8444-555555555555');
        expect(randomUUID).toHaveBeenCalledOnce();
    });

    it('falls back with getRandomValues when randomUUID is unavailable', () => {
        const bytes = Uint8Array.from({ length: 16 }, (_, index) => index);
        const getRandomValues = vi.fn((target: Uint8Array) => {
            target.set(bytes);
            return target;
        });
        vi.stubGlobal('crypto', { getRandomValues });

        const key = generateRequestKey();
        expect(getRandomValues).toHaveBeenCalledOnce();
        expect(key).toMatch(UUID_V4_PATTERN);
        expect(key.length).toBeLessThanOrEqual(64);
    });

    it('generates unique keys across calls without randomUUID', () => {
        vi.stubGlobal('crypto', {
            getRandomValues: (target: Uint8Array) => {
                for (let index = 0; index < target.length; index += 1) {
                    target[index] = Math.floor(Math.random() * 256);
                }
                return target;
            },
        });

        const keys = new Set(Array.from({ length: 20 }, () => generateRequestKey()));
        expect(keys.size).toBe(20);
    });
});
