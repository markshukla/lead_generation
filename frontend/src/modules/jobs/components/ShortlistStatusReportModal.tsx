'use client';

import { useCallback, useEffect, useId, useRef } from 'react';
import { Loader2, Printer, X } from 'lucide-react';
import { toast } from 'sonner';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { Button } from '@/components/ui/Button';
import { ShortlistStatusReportSheet } from '@/modules/jobs/components/ShortlistStatusReportSheet';
import {
    SHORTLIST_REPORT_TITLE,
    type ShortlistStatusReportModel,
} from '@/modules/jobs/utils/shortlistReport';
import {
    SHORTLIST_REPORT_PAGE_CONFIG,
    SHORTLIST_REPORT_STYLES,
} from '@/modules/jobs/styles/shortlistReportStyles';
import { usePrint } from '@/shared/print';
import { buildShortlistReportPrintHtml } from '@/modules/jobs/utils/buildShortlistReportPrintHtml';

type Props = {
    open: boolean;
    model: ShortlistStatusReportModel | null;
    onClose: () => void;
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter((element) => !element.hasAttribute('disabled') && element.offsetParent !== null);
}

export function ShortlistStatusReportModal({ open, model, onClose }: Props) {
    const titleId = useId();
    const dialogRef = useRef<HTMLDivElement>(null);
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const sheetRef = useRef<HTMLElement>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);

    const getBodyHtml = useCallback(async () => {
        if (!model) return null;
        return buildShortlistReportPrintHtml(model);
    }, [model]);

    const handlePrintError = useCallback((error: Error) => {
        toast.error(error.message || 'Unable to open print preview.');
    }, []);

    const { print, printing } = usePrint({
        getBodyHtml,
        title: SHORTLIST_REPORT_TITLE,
        styles: SHORTLIST_REPORT_STYLES,
        page: SHORTLIST_REPORT_PAGE_CONFIG,
        iframeTitle: 'Shortlist status report print preview',
        onError: handlePrintError,
    });

    useEffect(() => {
        if (!open) return;

        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);

        return () => {
            window.clearTimeout(focusTimer);
            previousFocusRef.current?.focus?.();
        };
    }, [open]);

    useEffect(() => {
        if (!open) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
                return;
            }

            if (event.key !== 'Tab' || !dialogRef.current) return;

            const focusable = getFocusableElements(dialogRef.current);
            if (focusable.length === 0) return;

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;

            if (event.shiftKey) {
                if (active === first || !dialogRef.current.contains(active)) {
                    event.preventDefault();
                    last.focus();
                }
                return;
            }

            if (active === last) {
                event.preventDefault();
                first.focus();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose, open]);

    const handlePrint = useCallback(() => {
        if (!model || printing) return;
        void print();
    }, [model, print, printing]);

    if (!open || !model) return null;

    return (
        <ModalBackdrop onClose={onClose}>
            <div
                ref={dialogRef}
                className="flex max-h-[92vh] w-[90vw] max-w-[1450px] flex-col overflow-hidden rounded-xl bg-slate-100 shadow-2xl"
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <div className="shortlist-report-modal-chrome flex shrink-0 items-center justify-end border-b border-slate-200 bg-white px-5 py-3">
                    <button
                        ref={closeButtonRef}
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                        aria-label="Close report preview"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-0">
                    <div className="mx-auto w-full rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
                        <ShortlistStatusReportSheet
                            ref={sheetRef}
                            model={model}
                            titleId={titleId}
                            previewMode
                        />
                    </div>
                </div>

                <div className="shortlist-report-modal-chrome sticky bottom-0 z-10 flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-white px-6 py-4 shadow-[0_-4px_16px_rgba(15,23,42,0.08)]">
                    <Button type="button" variant="outline" onClick={onClose} className="min-w-[96px]">
                        Close
                    </Button>
                    <Button
                        type="button"
                        onClick={handlePrint}
                        disabled={printing || model.totalCandidates === 0}
                        className="min-w-[160px] gap-2 border-0 bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm transition hover:from-violet-700 hover:to-purple-700 hover:shadow-md disabled:from-violet-400 disabled:to-purple-400"
                        aria-label="Print or save shortlist status report as PDF"
                    >
                        {printing ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <Printer className="h-4 w-4" aria-hidden="true" />
                        )}
                        Print / Save PDF
                    </Button>
                </div>
            </div>
        </ModalBackdrop>
    );
}
