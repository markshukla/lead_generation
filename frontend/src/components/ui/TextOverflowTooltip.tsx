'use client';

import {
    memo,
    useCallback,
    useEffect,
    useId,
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

export type TextOverflowTooltipProps = {
    /** Full text value; tooltip shows this when the cell display is truncated. */
    text: string;
    className?: string;
};

function TextOverflowTooltipInner({ text, className }: TextOverflowTooltipProps) {
    const anchorRef = useRef<HTMLSpanElement>(null);
    const longPressTimerRef = useRef<number | null>(null);
    const tooltipId = useId();

    const trimmed = text.trim();
    const [isTruncated, setIsTruncated] = useState(false);
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState({ top: 0, left: 0 });

    const measureTruncation = useCallback(() => {
        const el = anchorRef.current;
        if (!el || !trimmed) {
            setIsTruncated(false);
            return;
        }
        setIsTruncated(el.scrollWidth > el.clientWidth + 1);
    }, [trimmed]);

    const updatePosition = useCallback(() => {
        const el = anchorRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const maxLeft = window.innerWidth - TOOLTIP_MAX_WIDTH_PX - VIEWPORT_PADDING_PX;
        setCoords({
            top: rect.bottom + 6,
            left: Math.max(VIEWPORT_PADDING_PX, Math.min(rect.left, maxLeft)),
        });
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

    useEffect(() => {
        measureTruncation();
        const el = anchorRef.current;
        if (!el) return;
        const observer = new ResizeObserver(measureTruncation);
        observer.observe(el);
        return () => observer.disconnect();
    }, [measureTruncation]);

    useEffect(() => {
        if (!open) return;
        updatePosition();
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
                    'block min-w-0 truncate outline-none',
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
                        id={tooltipId}
                        role="tooltip"
                        className={cn(
                            'pointer-events-none fixed z-[200] max-w-[360px] rounded-lg border border-gray-200',
                            'bg-white px-3 py-2 text-[12px] leading-relaxed text-gray-800 shadow-lg',
                            'whitespace-normal break-words transition-opacity duration-200 ease-out',
                            open ? 'opacity-100' : 'opacity-0',
                        )}
                        style={{ top: coords.top, left: coords.left }}
                    >
                        {trimmed}
                    </div>,
                    document.body,
                )}
        </>
    );
}

export const TextOverflowTooltip = memo(TextOverflowTooltipInner);
