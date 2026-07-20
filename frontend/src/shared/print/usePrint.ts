'use client';

import { useCallback, useState } from 'react';
import { printHtmlDocument } from '@/shared/print/printIframe';
import type { UsePrintOptions } from '@/shared/print/types';

export function usePrint({
    getBodyHtml,
    title,
    styles = '',
    page,
    lang = 'en',
    iframeTitle = 'Print preview',
    onError,
}: UsePrintOptions) {
    const [printing, setPrinting] = useState(false);
    const [error, setError] = useState<Error | null>(null);

    const print = useCallback(async () => {
        const bodyHtml = await Promise.resolve(getBodyHtml());
        if (!bodyHtml) {
            const missingContentError = new Error('Unable to prepare print preview.');
            setError(missingContentError);
            onError?.(missingContentError);
            return;
        }

        setPrinting(true);
        setError(null);

        try {
            await printHtmlDocument({
                title,
                bodyHtml,
                styles,
                page,
                lang,
                iframeTitle,
            });
        } catch (caught) {
            const printError =
                caught instanceof Error ? caught : new Error('Unable to open print preview.');
            setError(printError);
            onError?.(printError);
        } finally {
            setPrinting(false);
        }
    }, [getBodyHtml, iframeTitle, lang, onError, page, styles, title]);

    return { print, printing, error };
}
