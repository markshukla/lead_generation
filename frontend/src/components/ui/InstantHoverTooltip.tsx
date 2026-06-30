'use client';

import {
    memo,
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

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

export type InstantHoverTooltipProps = {
    /** Tooltip body; when empty the child renders without hover chrome. */
    content?: string;
    children: ReactNode;
    className?: string;
};

function InstantHoverTooltipInner({ content, children, className }: InstantHoverTooltipProps) {
    const anchorRef = useRef<HTMLSpanElement>(null);
    const tooltipRef = useRef<HTMLDivElement>(null);
    const tooltipId = useId();
    const trimmed = content?.trim() ?? '';
    const hasContent = trimmed.length > 0;

    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState<TooltipCoords>({
        top: 0,
        left: 0,
        placement: 'above',
    });

    const updatePosition = useCallback(() => {
        const el = anchorRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const maxLeft = window.innerWidth - TOOLTIP_MAX_WIDTH_PX - VIEWPORT_PADDING_PX;
        const left = Math.max(VIEWPORT_PADDING_PX, Math.min(rect.left, maxLeft));
        const spaceAbove = rect.top;
        const spaceBelow = window.innerHeight - rect.bottom;
        const tooltipHeight = tooltipRef.current?.offsetHeight ?? MIN_FLIP_SPACE_PX;
        const needsFlip =
            spaceAbove < tooltipHeight + TOOLTIP_GAP_PX && spaceBelow > spaceAbove;
        const placement: TooltipPlacement = needsFlip ? 'below' : 'above';
        const top =
            placement === 'above' ? rect.top - TOOLTIP_GAP_PX : rect.bottom + TOOLTIP_GAP_PX;
        setCoords({ top, left, placement });
    }, []);

    useLayoutEffect(() => {
        if (!open || !hasContent) return;
        updatePosition();
    }, [open, hasContent, trimmed, updatePosition]);

    useEffect(() => {
        if (!open || !hasContent) return;
        const onScroll = () => updatePosition();
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onScroll);
        return () => {
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onScroll);
        };
    }, [open, hasContent, updatePosition]);

    if (!hasContent) {
        return <span className={className}>{children}</span>;
    }

    return (
        <>
            <span
                ref={anchorRef}
                className={cn('inline-block', className)}
                aria-describedby={open ? tooltipId : undefined}
                onMouseEnter={() => setOpen(true)}
                onMouseLeave={() => setOpen(false)}
                onFocus={() => setOpen(true)}
                onBlur={() => setOpen(false)}
            >
                {children}
            </span>
            {open &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        ref={tooltipRef}
                        id={tooltipId}
                        role="tooltip"
                        className={cn(
                            'pointer-events-none fixed z-[200] w-max max-w-[360px] rounded-lg border border-gray-200',
                            'bg-white px-3 py-2 text-[12px] leading-relaxed text-gray-800 shadow-lg',
                            'whitespace-pre-line break-words',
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

export const InstantHoverTooltip = memo(InstantHoverTooltipInner);
