'use client';

import {
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusDropdownOption = {
    value: string;
    label: string;
    /** Tailwind classes for badge dot (optional) */
    dot?: string;
    /** Tailwind classes for option row background when selected/hovered */
    bg?: string;
    /** Tailwind classes for label text color */
    text?: string;
};

export type StatusDropdownProps = {
    value: string;
    options: readonly StatusDropdownOption[];
    onChange: (value: string) => void;
    disabled?: boolean;
    loading?: boolean;
    className?: string;
    triggerClassName?: string;
    menuClassName?: string;
    ariaLabel?: string;
    /** Badge-style trigger (colored pill) vs plain text trigger */
    variant?: 'badge' | 'plain';
    align?: 'start' | 'end';
    maxMenuHeight?: number;
    autoFocus?: boolean;
    /** Resolve display styling when `value` is not present in `options`. */
    resolveOption?: (value: string) => StatusDropdownOption | undefined;
};

type MenuPosition = {
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
};

const MENU_GAP = 4;
const VIEWPORT_PADDING = 8;
const DEFAULT_MAX_MENU_HEIGHT = 280;

function optionHasBadgeStyle(option: StatusDropdownOption) {
    return Boolean(option.dot || option.bg || option.text);
}

function BadgeLabel({
    option,
    className,
}: {
    option: StatusDropdownOption;
    className?: string;
}) {
    return (
        <span className={cn('inline-flex items-center gap-1.5 text-[11px] font-semibold', option.text, className)}>
            {option.dot ? <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', option.dot)} aria-hidden /> : null}
            {option.label}
        </span>
    );
}

export function StatusDropdown({
    value,
    options,
    onChange,
    disabled = false,
    loading = false,
    className,
    triggerClassName,
    menuClassName,
    ariaLabel = 'Status',
    variant = 'badge',
    align = 'start',
    maxMenuHeight = DEFAULT_MAX_MENU_HEIGHT,
    autoFocus = false,
    resolveOption,
}: StatusDropdownProps) {
    const listboxId = useId();
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [menuStyle, setMenuStyle] = useState<MenuPosition | null>(null);
    const canPortal = typeof document !== 'undefined';

    const normalizedValue = (value || '').toLowerCase();
    const selected =
        options.find((o) => o.value.toLowerCase() === normalizedValue) ??
        resolveOption?.(normalizedValue) ??
        options[0] ??
        ({ value: value || '', label: value || '—' } satisfies StatusDropdownOption);

    const useBadgeVariant = variant === 'badge' && optionHasBadgeStyle(selected);

    const updateMenuPosition = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;

        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING;
        const spaceAbove = rect.top - VIEWPORT_PADDING;
        const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;

        const available = openUp ? spaceAbove : spaceBelow;
        const height = Math.max(120, Math.min(maxMenuHeight, available - MENU_GAP));

        const width = Math.max(rect.width, 140);
        let left = align === 'end' ? rect.right - width : rect.left;
        left = Math.max(VIEWPORT_PADDING, Math.min(left, window.innerWidth - width - VIEWPORT_PADDING));

        setMenuStyle(
            openUp
                ? {
                      bottom: window.innerHeight - rect.top + MENU_GAP,
                      left,
                      width,
                      maxHeight: height,
                  }
                : {
                      top: rect.bottom + MENU_GAP,
                      left,
                      width,
                      maxHeight: height,
                  },
        );
    }, [align, maxMenuHeight]);

    const openDropdown = useCallback(() => {
        updateMenuPosition();
        setOpen(true);
    }, [updateMenuPosition]);

    const closeDropdown = useCallback(() => {
        setOpen(false);
        setMenuStyle(null);
    }, []);

    useEffect(() => {
        if (!open) return;

        const close = () => closeDropdown();
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                triggerRef.current?.focus();
            }
        };
        const onScroll = (event: Event) => {
            const target = event.target;
            if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) return;
            close();
        };

        window.addEventListener('resize', updateMenuPosition);
        window.addEventListener('scroll', onScroll, true);
        document.addEventListener('keydown', onKeyDown);

        return () => {
            window.removeEventListener('resize', updateMenuPosition);
            window.removeEventListener('scroll', onScroll, true);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [closeDropdown, open, updateMenuPosition]);

    useEffect(() => {
        if (!open) return;

        const onPointerDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            closeDropdown();
        };

        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [closeDropdown, open]);

    useEffect(() => {
        if (autoFocus && !disabled) {
            triggerRef.current?.focus();
        }
    }, [autoFocus, disabled]);

    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (disabled || loading) return;
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openDropdown();
        }
    };

    const handleSelect = (next: string) => {
        if (next.toLowerCase() === normalizedValue) {
            closeDropdown();
            return;
        }
        onChange(next);
        closeDropdown();
        triggerRef.current?.focus();
    };

    const menu =
        open && canPortal && menuStyle
            ? createPortal(
                  <div
                      ref={menuRef}
                      id={listboxId}
                      role="listbox"
                      aria-label={ariaLabel}
                      className={cn(
                          'fixed z-[9999] overflow-y-auto overscroll-contain rounded-lg border border-gray-200 bg-white py-1 shadow-lg',
                          '[-webkit-overflow-scrolling:touch]',
                          menuClassName,
                      )}
                      style={
                          {
                              top: menuStyle.top,
                              bottom: menuStyle.bottom,
                              left: menuStyle.left,
                              width: menuStyle.width,
                              maxHeight: menuStyle.maxHeight,
                          } satisfies CSSProperties
                      }
                  >
                      {options.map((option) => {
                          const isSelected = option.value.toLowerCase() === normalizedValue;
                          const showBadge = variant === 'badge' && optionHasBadgeStyle(option);

                          return (
                              <button
                                  key={option.value}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  className={cn(
                                      'flex w-full items-center px-3 py-2 text-left text-xs text-[var(--text)]',
                                      'hover:bg-[var(--surface-muted)] focus-visible:bg-[var(--surface-muted)] focus-visible:outline-none',
                                      isSelected && 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-strong)]',
                                  )}
                                  onClick={() => handleSelect(option.value)}
                              >
                                  {showBadge ? (
                                      <BadgeLabel option={option} />
                                  ) : (
                                      <span className="truncate">{option.label}</span>
                                  )}
                              </button>
                          );
                      })}
                  </div>,
                  document.body,
              )
            : null;

    return (
        <div ref={rootRef} className={cn('relative inline-flex min-w-[7.5rem] max-w-full', className)}>
            <button
                ref={triggerRef}
                type="button"
                disabled={disabled || loading}
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listboxId : undefined}
                onClick={() => {
                    if (disabled || loading) return;
                    if (open) closeDropdown();
                    else openDropdown();
                }}
                onKeyDown={handleTriggerKeyDown}
                className={cn(
                    'inline-flex w-full items-center justify-between gap-2 rounded-md border border-transparent py-1 pl-2 pr-1.5 text-left',
                    'text-[11px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30',
                    'disabled:cursor-not-allowed disabled:opacity-70',
                    useBadgeVariant && selected.bg,
                    !useBadgeVariant && 'border-gray-200 bg-white px-3 py-2 text-sm text-gray-900',
                    triggerClassName,
                )}
            >
                {useBadgeVariant ? (
                    <BadgeLabel option={selected} />
                ) : (
                    <span className="truncate">{selected.label}</span>
                )}
                {loading ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-gray-500" aria-hidden />
                ) : (
                    <ChevronDown
                        className={cn(
                            'h-3.5 w-3.5 shrink-0 text-gray-500 transition-transform',
                            open && 'rotate-180',
                        )}
                        aria-hidden
                    />
                )}
            </button>
            {menu}
        </div>
    );
}
