import { describe, expect, it, vi } from 'vitest';
import {
    appendReturnTo,
    buildDetailHrefWithReturnTo,
    buildReturnTo,
    navigateBackAction,
    resolveFallbackHref,
    sanitizeReturnTo,
} from '@/lib/navigation/backNavigation';

describe('sanitizeReturnTo', () => {
    it('accepts safe in-app paths', () => {
        expect(sanitizeReturnTo('/candidates?page=2')).toBe('/candidates?page=2');
    });

    it('rejects external and malformed values', () => {
        expect(sanitizeReturnTo('https://evil.test')).toBeNull();
        expect(sanitizeReturnTo('//evil.test/path')).toBeNull();
        expect(sanitizeReturnTo('javascript:alert(1)')).toBeNull();
    });
});

describe('resolveFallbackHref', () => {
    it('derives list routes from detail paths', () => {
        expect(resolveFallbackHref('/jobs/42')).toBe('/jobs');
        expect(resolveFallbackHref('/candidates/42/contact')).toBe('/candidates');
        expect(resolveFallbackHref('/benchpool/99/contact')).toBe('/benchpool');
    });

    it('uses central override map for exceptions', () => {
        expect(resolveFallbackHref('/bulk-email')).toBe('/candidates');
    });

    it('falls back to dashboard for root-like paths', () => {
        expect(resolveFallbackHref('/')).toBe('/dashboard');
    });
});

describe('appendReturnTo', () => {
    it('adds returnTo query param', () => {
        expect(appendReturnTo('/candidates/1/contact', '/candidates?page=2')).toBe(
            '/candidates/1/contact?returnTo=%2Fcandidates%3Fpage%3D2',
        );
    });
});

describe('buildReturnTo', () => {
    it('combines pathname and search', () => {
        expect(buildReturnTo('/jobs', '?tab=open')).toBe('/jobs?tab=open');
    });
});

describe('buildDetailHrefWithReturnTo', () => {
    it('builds expand target with encoded returnTo', () => {
        expect(
            buildDetailHrefWithReturnTo('/candidates/5/contact', '/candidates', ''),
        ).toBe('/candidates/5/contact?returnTo=%2Fcandidates');
    });
});

describe('navigateBackAction', () => {
    it('prefers returnTo query', () => {
        const router = { back: vi.fn(), push: vi.fn() };
        navigateBackAction({
            router,
            pathname: '/jobs/1',
            searchParams: { get: () => '/jobs?status=open' },
            historyLength: 5,
        });
        expect(router.push).toHaveBeenCalledWith('/jobs?status=open');
        expect(router.back).not.toHaveBeenCalled();
    });

    it('uses history when no returnTo', () => {
        const router = { back: vi.fn(), push: vi.fn() };
        navigateBackAction({
            router,
            pathname: '/jobs/1',
            searchParams: { get: () => null },
            historyLength: 3,
        });
        expect(router.back).toHaveBeenCalled();
    });

    it('uses resolved fallback when no history', () => {
        const router = { back: vi.fn(), push: vi.fn() };
        navigateBackAction({
            router,
            pathname: '/jobs/1',
            searchParams: { get: () => null },
            historyLength: 1,
        });
        expect(router.push).toHaveBeenCalledWith('/jobs');
    });
});
