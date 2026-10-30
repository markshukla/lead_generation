'use client';

import { useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
    navigateBackAction,
    resolveFallbackHref,
    RETURN_TO_QUERY_PARAM,
    sanitizeReturnTo,
} from '@/lib/navigation/backNavigation';

export type UseNavigateBackOptions = {
    paramName?: string;
    fallbackOverride?: string | null;
};

export function useNavigateBack(options?: UseNavigateBackOptions) {
    const router = useRouter();
    const pathname = usePathname() ?? '/';
    const searchParams = useSearchParams();
    const paramName = options?.paramName ?? RETURN_TO_QUERY_PARAM;

    const fallbackHref = useMemo(() => {
        const override = sanitizeReturnTo(options?.fallbackOverride ?? null);
        return override ?? resolveFallbackHref(pathname);
    }, [options?.fallbackOverride, pathname]);

    const returnToFromQuery = useMemo(
        () => sanitizeReturnTo(searchParams.get(paramName)),
        [paramName, searchParams],
    );

    const navigateBack = useCallback(() => {
        navigateBackAction({
            router,
            pathname,
            searchParams,
            historyLength: typeof window !== 'undefined' ? window.history.length : 1,
            paramName,
            fallbackOverride: options?.fallbackOverride,
        });
    }, [options?.fallbackOverride, paramName, pathname, router, searchParams]);

    return { navigateBack, fallbackHref, returnToFromQuery };
}
