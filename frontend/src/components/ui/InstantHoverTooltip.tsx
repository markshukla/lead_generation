'use client';

import {
    memo,
    useId,
    useState,
    type ReactNode,
} from 'react';
import {
    FloatingPortal,
    autoUpdate,
    flip,
    offset,
    safePolygon,
    shift,
    size,
    useDismiss,
    useFloating,
    useFocus,
    useHover,
    useInteractions,
    useRole,
} from '@floating-ui/react';
import { cn } from '@/lib/utils';

const TOOLTIP_MAX_WIDTH_PX = 360;
const VIEWPORT_PADDING_PX = 12;
const TOOLTIP_OFFSET_PX = 8;
const TOOLTIP_MAX_HEIGHT_CAP_PX = 600;

export type InstantHoverTooltipProps = {
    /** Tooltip body; when empty the child renders without hover chrome. */
    content?: string | ReactNode;
    children: ReactNode;
    className?: string;
};

function hasTooltipContent(content: string | ReactNode | undefined): boolean {
    if (content === null || content === undefined) return false;
    if (typeof content === 'string') return content.trim().length > 0;
    return true;
}

function tooltipHeightCapPx(): number {
    if (typeof window === 'undefined') return TOOLTIP_MAX_HEIGHT_CAP_PX;
    return Math.min(window.innerHeight * 0.7, TOOLTIP_MAX_HEIGHT_CAP_PX);
}

function InstantHoverTooltipInner({ content, children, className }: InstantHoverTooltipProps) {
    const tooltipId = useId();
    const hasContent = hasTooltipContent(content);
    const [open, setOpen] = useState(false);

    const { refs, floatingStyles, context } = useFloating({
        open: hasContent ? open : false,
        onOpenChange: setOpen,
        placement: 'top',
        strategy: 'fixed',
        whileElementsMounted: autoUpdate,
        middleware: [
            offset(TOOLTIP_OFFSET_PX),
            flip({
                padding: VIEWPORT_PADDING_PX,
                fallbackPlacements: ['bottom', 'top', 'right', 'left'],
            }),
            shift({ padding: VIEWPORT_PADDING_PX }),
            size({
                padding: VIEWPORT_PADDING_PX,
                apply({ availableHeight, elements }) {
                    const maxHeight = Math.min(tooltipHeightCapPx(), availableHeight);
                    Object.assign(elements.floating.style, {
                        maxHeight: `${Math.max(maxHeight, 48)}px`,
                        overflowY: 'auto',
                    });
                },
            }),
        ],
    });

    const hover = useHover(context, {
        move: false,
        delay: { open: 0, close: 100 },
        handleClose: safePolygon({ buffer: 4 }),
    });
    const focus = useFocus(context);
    const dismiss = useDismiss(context, { escapeKey: true });
    const role = useRole(context, { role: 'tooltip' });
    const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);

    if (!hasContent) {
        return <span className={className}>{children}</span>;
    }

    const isPlainText = typeof content === 'string';

    return (
        <>
            <span
                ref={refs.setReference}
                className={cn('inline-block', className)}
                {...getReferenceProps({
                    tabIndex: 0,
                    'aria-describedby': open ? tooltipId : undefined,
                })}
            >
                {children}
            </span>
            {open ? (
                <FloatingPortal>
                    <div
                        ref={refs.setFloating}
                        id={tooltipId}
                        style={{
                            ...floatingStyles,
                            maxWidth: Math.min(
                                TOOLTIP_MAX_WIDTH_PX,
                                typeof window !== 'undefined'
                                    ? window.innerWidth - VIEWPORT_PADDING_PX * 2
                                    : TOOLTIP_MAX_WIDTH_PX,
                            ),
                        }}
                        {...getFloatingProps()}
                        className={cn(
                            'pointer-events-auto z-[200] w-max rounded-lg border border-gray-200',
                            'bg-white px-3 py-2 text-[12px] leading-relaxed text-gray-800 shadow-lg',
                            'overscroll-contain scroll-smooth break-words',
                            isPlainText && 'whitespace-pre-line',
                        )}
                    >
                        {content}
                    </div>
                </FloatingPortal>
            ) : null}
        </>
    );
}

export const InstantHoverTooltip = memo(InstantHoverTooltipInner);
