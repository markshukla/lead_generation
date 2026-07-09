'use client';

import {
    memo,
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
    type FocusEvent,
    type MouseEvent,
    type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const LONG_PRESS_MS = 450;
const TOOLTIP_MAX_WIDTH_PX = 360;
const VIEWPORT_PADDING_PX = 8;
const TOOLTIP_GAP_PX = 8;
const MIN_FLIP_SPACE_PX = 48;

type TooltipPlacement = 'above' | 'below';

type TooltipCoords = {
    top: number;
    left: number;
    placement: TooltipPlacement;
};

export type TextOverflowTooltipProps = {
    /** Full text value; tooltip shows this when the cell display is truncated. */
    text: string;
    className?: string;
};

function TextOverflowTooltipInner({ text, className }: TextOverflowTooltipProps) {
    const longPressTimerRef = useRef<number | null>(null);
    const tooltipId = useId();

    const trimmed = text.trim();
    const [isTruncated, setIsTruncated] = useState(false);
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState<TooltipCoords>({
        top: 0,
        left: 0,
        placement: 'above',
    });
    const tooltipRef = useRef<HTMLDivElement>(null);
    const anchorNodeRef = useRef<HTMLSpanElement | null>(null);

    const measureTruncation = useCallback((node: HTMLSpanElement | null) => {
        if (!node || !trimmed) {
            setIsTruncated(false);
            return;
        }
        setIsTruncated(node.scrollWidth > node.clientWidth + 1);
    }, [trimmed]);

    const anchorRef = useCallback(
        (node: HTMLSpanElement | null) => {
            anchorNodeRef.current = node;
            measureTruncation(node);
            if (!node) return;
            const observer = new ResizeObserver(() => measureTruncation(node));
            observer.observe(node);
            return () => observer.disconnect();
        },
        [measureTruncation],
    );

    const updatePosition = useCallback(() => {
        const el = anchorNodeRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const maxLeft = window.innerWidth - TOOLTIP_MAX_WIDTH_PX - VIEWPORT_PADDING_PX;
        const left = Math.max(VIEWPORT_PADDING_PX, Math.min(rect.left, maxLeft));
        const spaceAbove = rect.top;
        const spaceBelow = window.innerHeight - rect.bottom;
        const tooltipHeight = tooltipRef.current?.offsetHeight ?? MIN_FLIP_SPACE_PX;
        const needsFlip =
            spaceAbove < tooltipHeight + TOOLTIP_GAP_PX &&
            spaceBelow > spaceAbove;

        const placement: TooltipPlacement = needsFlip ? 'below' : 'above';
        const top =
            placement === 'above'
                ? rect.top - TOOLTIP_GAP_PX
                : rect.bottom + TOOLTIP_GAP_PX;

        setCoords({ top, left, placement });
    }, []);

    const showTooltip = useCallback(() => {
        if (!isTruncated) return;
        updatePosition();
        setOpen(true);
    }, [isTruncated, updatePosition]);

    const hideTooltip = useCallback(() => {
        setOpen(false);
    }, []);

    const clearLongPress = useCallback(() => {
        if (longPressTimerRef.current != null) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    }, []);

    useLayoutEffect(() => {
        if (!open) return;
        updatePosition();
    }, [open, trimmed, updatePosition]);

    useEffect(() => {
        if (!open) return;
        const onScroll = () => updatePosition();
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onScroll);
        return () => {
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onScroll);
        };
    }, [open, updatePosition]);

    useEffect(() => () => clearLongPress(), [clearLongPress]);

    if (!trimmed) {
        return <span className="text-gray-300">—</span>;
    }

    const handleMouseEnter = (event: MouseEvent<HTMLSpanElement>) => {
        if (event.currentTarget.matches(':focus-visible')) return;
        showTooltip();
    };

    const handleFocus = (event: FocusEvent<HTMLSpanElement>) => {
        if (!event.currentTarget.matches(':focus-visible')) return;
        showTooltip();
    };

    const handleTouchStart = () => {
        if (!isTruncated) return;
        clearLongPress();
        longPressTimerRef.current = window.setTimeout(() => {
            showTooltip();
        }, LONG_PRESS_MS);
    };

    const handleTouchEnd = () => {
        clearLongPress();
    };

    return (
        <>
            <span
                ref={anchorRef}
                tabIndex={isTruncated ? 0 : undefined}
                role={isTruncated ? 'button' : undefined}
                aria-label={isTruncated ? trimmed : undefined}
                aria-describedby={open && isTruncated ? tooltipId : undefined}
                className={cn(
                    'block w-full min-w-0 truncate outline-none',
                    isTruncated && 'focus-visible:rounded focus-visible:ring-2 focus-visible:ring-purple-400/60',
                    className,
                )}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={hideTooltip}
                onFocus={handleFocus}
                onBlur={hideTooltip}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={handleTouchEnd}
            >
                {trimmed}
            </span>
            {open &&
                isTruncated &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        ref={tooltipRef}
                        id={tooltipId}
                        role="tooltip"
                        className={cn(
                            'pointer-events-none fixed z-[200] w-max max-w-[360px] rounded-lg border border-gray-200',
                            'bg-white px-3 py-2 text-[12px] leading-relaxed text-gray-800 shadow-lg',
                            'whitespace-normal break-words transition-opacity duration-200 ease-out',
                            open ? 'opacity-100' : 'opacity-0',
                        )}
                        style={{
                            top: coords.top,
                            left: coords.left,
                            transform:
                                coords.placement === 'above' ? 'translateY(-100%)' : undefined,
                        }}
                    >
                        {trimmed}
                    </div>,
                    document.body,
                )}
        </>
    );
}

export const TextOverflowTooltip = memo(TextOverflowTooltipInner);
