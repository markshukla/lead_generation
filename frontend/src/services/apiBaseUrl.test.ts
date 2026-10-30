import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveApiBaseUrl } from '@/services/apiBaseUrl';

function mockBrowserLocation(location: Pick<Location, 'hostname' | 'origin' | 'protocol'>) {
    vi.stubGlobal('location', {
        ...window.location,
        hostname: location.hostname,
        origin: location.origin,
        protocol: location.protocol,
    } as Location);
}

describe('resolveApiBaseUrl', () => {
    const originalEnv = process.env.NEXT_PUBLIC_API_URL;

    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        if (originalEnv === undefined) {
            delete process.env.NEXT_PUBLIC_API_URL;
        } else {
            process.env.NEXT_PUBLIC_API_URL = originalEnv;
        }
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    describe('local development', () => {
        beforeEach(() => {
            mockBrowserLocation({
                hostname: 'localhost',
                origin: 'http://localhost:3000',
                protocol: 'http:',
            });
        });

        it('uses NEXT_PUBLIC_API_URL on localhost when set', () => {
            process.env.NEXT_PUBLIC_API_URL = 'http://localhost:8000';
            expect(resolveApiBaseUrl()).toBe('http://localhost:8000');
        });

        it('falls back to default Django port when env is missing', () => {
            delete process.env.NEXT_PUBLIC_API_URL;
            expect(resolveApiBaseUrl()).toBe('http://localhost:8000');
        });

        it('allows a separate dev API host from localhost frontend', () => {
            process.env.NEXT_PUBLIC_API_URL = 'http://192.168.1.50:8000';
            expect(resolveApiBaseUrl()).toBe('http://192.168.1.50:8000');
        });
    });

    describe('deployed same-origin nginx proxy', () => {
        it('ignores stale cross-host IPv4 env and uses page origin', () => {
            mockBrowserLocation({
                hostname: 'leadgen.tech-beam.com',
                origin: 'https://leadgen.tech-beam.com',
                protocol: 'https:',
            });
            process.env.NEXT_PUBLIC_API_URL = 'http://13.127.171.230';
            expect(resolveApiBaseUrl()).toBe('https://leadgen.tech-beam.com');
        });

        it('uses page origin when env host matches the page', () => {
            mockBrowserLocation({
                hostname: 'leadgen.tech-beam.com',
                origin: 'https://leadgen.tech-beam.com',
                protocol: 'https:',
            });
            process.env.NEXT_PUBLIC_API_URL = 'https://leadgen.tech-beam.com';
            expect(resolveApiBaseUrl()).toBe('https://leadgen.tech-beam.com');
        });

        it('uses page origin when env is missing', () => {
            mockBrowserLocation({
                hostname: '200.141.9.69',
                origin: 'http://200.141.9.69',
                protocol: 'http:',
            });
            delete process.env.NEXT_PUBLIC_API_URL;
            expect(resolveApiBaseUrl()).toBe('http://200.141.9.69');
        });

        it('ignores insecure cross-host env on HTTPS pages (mixed-content misconfig)', () => {
            mockBrowserLocation({
                hostname: 'app.example.com',
                origin: 'https://app.example.com',
                protocol: 'https:',
            });
            process.env.NEXT_PUBLIC_API_URL = 'http://legacy-api.example.com';
            expect(resolveApiBaseUrl()).toBe('https://app.example.com');
        });
    });

    describe('intentional separate API host', () => {
        it('keeps HTTPS cross-host API URL when hostname is not an IP', () => {
            mockBrowserLocation({
                hostname: 'app.example.com',
                origin: 'https://app.example.com',
                protocol: 'https:',
            });
            process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com';
            expect(resolveApiBaseUrl()).toBe('https://api.example.com');
        });
    });

    describe('server-side (no window)', () => {
        it('uses NEXT_PUBLIC_API_URL when window is undefined', () => {
            vi.stubGlobal('window', undefined);
            process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com';
            expect(resolveApiBaseUrl()).toBe('https://api.example.com');
        });
    });
});
