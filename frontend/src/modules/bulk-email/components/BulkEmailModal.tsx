'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BulkEmailPage } from '@/modules/bulk-email/pages/BulkEmailPage';
import type { BulkEmailLaunchConfig } from '@/modules/bulk-email/types';

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    launch?: BulkEmailLaunchConfig | null;
};

type ModalSize = {
    width: number;
    height: number;
};

type ModalPosition = {
    x: number;
    y: number;
};

type ResizeDirection = 'right' | 'bottom' | 'corner';

const MODAL_VIEWPORT_PADDING = 32;
const MIN_MODAL_WIDTH = 1200;
const MIN_MODAL_HEIGHT = 700;
const HEADER_DRAG_BAND = 72;
const HEADER_MIN_VISIBLE = 48;
const MIN_GRAB_WIDTH = 140;

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

function clampModalPosition(left: number, top: number, width: number, height: number): ModalPosition {
    const minLeft = -(width - MIN_GRAB_WIDTH);
    const maxLeft = window.innerWidth - MIN_GRAB_WIDTH;
    const minTop = -(HEADER_DRAG_BAND - HEADER_MIN_VISIBLE);
    const maxTop = window.innerHeight - HEADER_MIN_VISIBLE;

    return {
        x: clamp(left, minLeft, maxLeft),
        y: clamp(top, minTop, maxTop),
    };
}

export function BulkEmailModal({ open, onOpenChange, launch = null }: Props) {
    const [shouldRender, setShouldRender] = useState(open);
    const [prevOpen, setPrevOpen] = useState(open);
    const [size, setSize] = useState<ModalSize | null>(null);
    const [position, setPosition] = useState<ModalPosition | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
    const modalRef = useRef<HTMLDivElement>(null);
    const canPortal = typeof document !== 'undefined';

    if (open !== prevOpen) {
        setPrevOpen(open);
        if (open) {
            setShouldRender(true);
            setIsDirty(false);
            setShowDiscardConfirm(false);
        }
    }

    const stopModalEvent = useCallback((event: React.SyntheticEvent) => {
        event.stopPropagation();
    }, []);

    const closeModal = useCallback(() => {
        setShowDiscardConfirm(false);
        onOpenChange(false);
    }, [onOpenChange]);

    const requestClose = useCallback(() => {
        if (isDirty) {
            setShowDiscardConfirm(true);
            return;
        }
        closeModal();
    }, [closeModal, isDirty]);

    useEffect(() => {
        if (open) return;

        const timeout = window.setTimeout(() => {
            setShouldRender(false);
            setSize(null);
            setPosition(null);
            setIsDragging(false);
            setIsDirty(false);
            setShowDiscardConfirm(false);
        }, 180);
        return () => window.clearTimeout(timeout);
    }, [open]);

    useEffect(() => {
        if (!open) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (showDiscardConfirm) return;
            event.preventDefault();
            event.stopPropagation();
        };

        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [open, showDiscardConfirm]);

    useEffect(() => {
        if (!open) return;

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [open]);

    const getModalDimensions = useCallback(() => {
        const modal = modalRef.current;
        if (modal) {
            const rect = modal.getBoundingClientRect();
            return { width: rect.width, height: rect.height };
        }
        return { width: MIN_MODAL_WIDTH, height: MIN_MODAL_HEIGHT };
    }, []);

    const startDrag = useCallback(
        (event: ReactPointerEvent<HTMLElement>) => {
            const target = event.target as HTMLElement;
            if (target.closest('button, a, input, select, textarea, [role="button"]')) {
                return;
            }

            event.preventDefault();

            const modal = modalRef.current;
            if (!modal) return;

            const rect = modal.getBoundingClientRect();
            const startX = event.clientX;
            const startY = event.clientY;
            const originLeft = position?.x ?? rect.left;
            const originTop = position?.y ?? rect.top;

            if (!position) {
                setPosition({ x: originLeft, y: originTop });
            }

            setIsDragging(true);

            const previousUserSelect = document.body.style.userSelect;
            document.body.style.userSelect = 'none';

            const onPointerMove = (moveEvent: PointerEvent) => {
                const { width, height } = getModalDimensions();
                const next = clampModalPosition(
                    originLeft + moveEvent.clientX - startX,
                    originTop + moveEvent.clientY - startY,
                    width,
                    height,
                );
                setPosition(next);
            };

            const onPointerUp = () => {
                setIsDragging(false);
                document.body.style.userSelect = previousUserSelect;
                window.removeEventListener('pointermove', onPointerMove);
                window.removeEventListener('pointerup', onPointerUp);
            };

            window.addEventListener('pointermove', onPointerMove);
            window.addEventListener('pointerup', onPointerUp);
        },
        [getModalDimensions, position],
    );

    const startResize = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>, direction: ResizeDirection) => {
            event.preventDefault();
            event.stopPropagation();

            const modal = modalRef.current;
            if (!modal) return;

            const startRect = modal.getBoundingClientRect();
            const startX = event.clientX;
            const startY = event.clientY;
            const startLeft = position?.x ?? startRect.left;
            const startTop = position?.y ?? startRect.top;

            if (!position) {
                setPosition({ x: startLeft, y: startTop });
            }

            const maxWidth = Math.max(320, window.innerWidth - MODAL_VIEWPORT_PADDING);
            const maxHeight = Math.max(320, window.innerHeight - MODAL_VIEWPORT_PADDING);
            const minWidth = Math.min(MIN_MODAL_WIDTH, maxWidth);
            const minHeight = Math.min(MIN_MODAL_HEIGHT, maxHeight);

            const onPointerMove = (moveEvent: PointerEvent) => {
                const nextWidth =
                    direction === 'right' || direction === 'corner'
                        ? clamp(startRect.width + moveEvent.clientX - startX, minWidth, maxWidth)
                        : startRect.width;
                const nextHeight =
                    direction === 'bottom' || direction === 'corner'
                        ? clamp(startRect.height + moveEvent.clientY - startY, minHeight, maxHeight)
                        : startRect.height;

                setSize({
                    width: nextWidth,
                    height: nextHeight,
                });

                setPosition((current) => {
                    const base = current ?? { x: startLeft, y: startTop };
                    return clampModalPosition(base.x, base.y, nextWidth, nextHeight);
                });
            };

            const onPointerUp = () => {
                window.removeEventListener('pointermove', onPointerMove);
                window.removeEventListener('pointerup', onPointerUp);
            };

            window.addEventListener('pointermove', onPointerMove);
            window.addEventListener('pointerup', onPointerUp);
        },
        [position],
    );

    const isPositioned = position != null;
    const openTransform = open ? 'scale(1)' : 'scale(0.985)';
    const centeredTransform = open ? 'translate(-50%, -50%) scale(1)' : 'translate(-50%, -50%) scale(0.985)';

    if (!canPortal || !shouldRender) return null;

    return createPortal(
        <div
            className={cn(
                'fixed inset-0 z-[100] bg-slate-950/45 backdrop-blur-sm transition-opacity duration-200',
                open ? 'opacity-100' : 'opacity-0',
            )}
            onClick={stopModalEvent}
            onMouseDown={stopModalEvent}
            onPointerDown={stopModalEvent}
        >
            <div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-label="Send Bulk Email"
                className={cn(
                    'fixed overflow-hidden rounded-2xl bg-[#F9FAFB] shadow-[0_24px_80px_rgba(15,23,42,0.28)]',
                    !isDragging && 'transition-all duration-200',
                    !size && 'h-[92vh] w-[95vw] max-w-[1700px]',
                    open ? 'opacity-100' : 'opacity-0',
                )}
                style={{
                    ...(size
                        ? {
                              width: size.width,
                              height: size.height,
                              maxWidth: 'calc(100vw - 32px)',
                              maxHeight: 'calc(100vh - 32px)',
                          }
                        : undefined),
                    ...(isPositioned
                        ? {
                              left: position.x,
                              top: position.y,
                              transform: openTransform,
                          }
                        : {
                              left: '50%',
                              top: '50%',
                              transform: centeredTransform,
                          }),
                }}
                onClick={stopModalEvent}
                onMouseDown={stopModalEvent}
                onPointerDown={stopModalEvent}
            >
                <button
                    type="button"
                    onClick={requestClose}
                    className="absolute right-4 top-4 z-30 inline-flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm transition hover:bg-gray-50 hover:text-gray-800"
                    aria-label="Close send bulk email"
                >
                    <X className="h-4 w-4" />
                </button>
                <BulkEmailPage
                    key={launch?.sessionKey ?? 'standalone'}
                    modal
                    recipients={launch?.recipients}
                    jobContext={launch?.jobContext}
                    source={launch?.source ?? 'standalone'}
                    onHeaderPointerDown={startDrag}
                    isDragging={isDragging}
                    onDirtyChange={setIsDirty}
                />
                <div
                    aria-hidden="true"
                    className="absolute bottom-4 right-0 top-14 z-20 w-2 cursor-ew-resize transition hover:bg-purple-200/50"
                    onPointerDown={(event) => startResize(event, 'right')}
                />
                <div
                    aria-hidden="true"
                    className="absolute bottom-0 left-4 right-4 z-20 h-2 cursor-ns-resize transition hover:bg-purple-200/50"
                    onPointerDown={(event) => startResize(event, 'bottom')}
                />
                <div
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 z-30 h-5 w-5 cursor-nwse-resize rounded-tl-lg transition hover:bg-purple-200/70"
                    onPointerDown={(event) => startResize(event, 'corner')}
                />
            </div>
            <ConfirmDialog
                open={showDiscardConfirm}
                title="Discard your draft?"
                message="You have unsaved changes."
                cancelLabel="Continue Editing"
                confirmLabel="Discard"
                confirmVariant="danger"
                onCancel={() => setShowDiscardConfirm(false)}
                onConfirm={closeModal}
            />
        </div>,
        document.body,
    );
}
