export type PrintPageSize = 'A4' | 'Letter';

export type PrintOrientation = 'portrait' | 'landscape';

export type PrintMarginMm = {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
};

export type PrintPageConfig = {
    size?: PrintPageSize;
    orientation?: PrintOrientation;
    marginMm?: PrintMarginMm;
};

export type PrintHtmlDocumentOptions = {
    title: string;
    bodyHtml: string;
    /** Domain-specific CSS appended after shared base styles. */
    styles?: string;
    page?: PrintPageConfig;
    lang?: string;
    iframeTitle?: string;
    /** Milliseconds to wait for afterprint before resolving (Safari fallback). */
    afterPrintFallbackMs?: number;
};

export type UsePrintOptions = {
    getBodyHtml: () => string | null | undefined | Promise<string | null | undefined>;
    title: string;
    styles?: string;
    page?: PrintPageConfig;
    lang?: string;
    iframeTitle?: string;
    onError?: (error: Error) => void;
};
