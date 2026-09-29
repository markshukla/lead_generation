'use client';

import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ColumnFilterOption, ColumnFilterPopoverProps } from '@/shared/table/types';

const MOBILE_BREAKPOINT = '(max-width: 767px)';
const PANEL_WIDTH = 250;
const VIEWPORT_PADDING = 8;

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
    if (!container) return [];
    return Array.from(
        container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
    );
}

function computePanelPosition(triggerRect: DOMRect) {
    const left = Math.min(
        Math.max(triggerRect.left + triggerRect.width / 2 - PANEL_WIDTH / 2, VIEWPORT_PADDING),
        window.innerWidth - PANEL_WIDTH - VIEWPORT_PADDING,
    );
    const top = triggerRect.bottom + 6;
    const maxHeight = Math.max(180, window.innerHeight - top - VIEWPORT_PADDING);
    return { top, left, width: PANEL_WIDTH, maxHeight };
}

function clampPanelPosition(top: number, left: number, width: number) {
    const clampedLeft = Math.min(
        Math.max(left, VIEWPORT_PADDING),
        Math.max(VIEWPORT_PADDING, window.innerWidth - width - VIEWPORT_PADDING),
    );
    const clampedTop = Math.min(
        Math.max(top, VIEWPORT_PADDING),
        Math.max(VIEWPORT_PADDING, window.innerHeight - 180),
    );
    const maxHeight = Math.max(180, window.innerHeight - clampedTop - VIEWPORT_PADDING);
    return { top: clampedTop, left: clampedLeft, width, maxHeight };
}

type OptionRowProps = {
    option: ColumnFilterOption;
    selected: boolean;
    active: boolean;
    onToggle: () => void;
    optionRef?: (node: HTMLButtonElement | null) => void;
    onKeyDown?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
};

function OptionRow({ option, selected, active, onToggle, optionRef, onKeyDown }: OptionRowProps) {
    const hasStatusColors = Boolean(option.dot && option.bg && option.text);

    return (
        <li role="none">
            <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={selected}
                ref={optionRef}
                onClick={onToggle}
                onKeyDown={onKeyDown}
                className={cn(
                    'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40',
                    hasStatusColors
                        ? cn(
                              selected ? option.bg : 'hover:bg-gray-50',
                              selected ? option.text : 'text-gray-700 hover:text-gray-900',
                          )
                        : cn(
                              'hover:bg-purple-50',
                              selected ? 'bg-purple-50/80 text-purple-900' : 'text-gray-700',
                          ),
                    active && 'ring-2 ring-purple-400/20',
                )}
            >
                <span
                    className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                        selected
                            ? 'border-purple-600 bg-purple-600 text-white'
                            : 'border-gray-300 bg-white',
                    )}
                    aria-hidden
                >
                    {selected ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                    {hasStatusColors ? (
                        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', option.dot)} aria-hidden />
                    ) : null}
                    <span className="truncate font-medium">{option.label}</span>
                </span>
            </button>
        </li>
    );
}

export function ColumnFilterPopover({
    title,
    options,
    selectedValues,
    onChange,
    multiSelect = true,
    searchable = false,
    align = 'center',
    className,
    clearLabel = 'Clear Filter',
    searchPlaceholder = 'Search…',
    panelId,
}: ColumnFilterPopoverProps) {
    const generatedId = useId();
    const resolvedPanelId = panelId ?? `column-filter-${generatedId.replace(/:/g, '')}`;
    const triggerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const [open, setOpen] = useState(false);
    const [isMobileSheet, setIsMobileSheet] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const [panelStyle, setPanelStyle] = useState<{
        top: number;
        left: number;
        width: number;
        maxHeight: number;
    } | null>(null);
    const [dragPanelStyle, setDragPanelStyle] = useState<{
        top: number;
        left: number;
        width: number;
        maxHeight: number;
    } | null>(null);
    const dragStateRef = useRef<{
        startX: number;
        startY: number;
        top: number;
        left: number;
        width: number;
    } | null>(null);

    const isActive = selectedValues.length > 0;
    const triggerLabel = isActive ? `${title} (${selectedValues.length})` : title;
    const canPortal = typeof document !== 'undefined';
    const effectivePanelStyle = dragPanelStyle ?? panelStyle;

    const filteredOptions = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return options;
        return options.filter((option) => option.label.toLowerCase().includes(normalized));
    }, [options, query]);

    const navigableCount = filteredOptions.length;

    const updatePanelPosition = useCallback(() => {
        const triggerRect = triggerRef.current?.getBoundingClientRect();
        if (!triggerRect) return;
        setPanelStyle(computePanelPosition(triggerRect));
    }, []);

    const closePanel = useCallback(() => {
        setOpen(false);
        setQuery('');
        setActiveIndex(0);
        setDragPanelStyle(null);
        dragStateRef.current = null;
        triggerRef.current?.focus();
    }, []);

    const toggleValue = useCallback(
        (value: string) => {
            if (!multiSelect) {
                onChange(selectedValues.includes(value) ? [] : [value]);
                closePanel();
                return;
            }
            if (selectedValues.includes(value)) {
                onChange(selectedValues.filter((entry) => entry !== value));
                return;
            }
            onChange([...selectedValues, value]);
        },
        [closePanel, multiSelect, onChange, selectedValues],
    );

    const clearFilter = useCallback(() => {
        onChange([]);
    }, [onChange]);

    useEffect(() => {
        const mediaQuery = window.matchMedia(MOBILE_BREAKPOINT);
        const sync = () => setIsMobileSheet(mediaQuery.matches);
        sync();
        mediaQuery.addEventListener('change', sync);
        return () => mediaQuery.removeEventListener('change', sync);
    }, []);

    useEffect(() => {
        if (!open) return;
        updatePanelPosition();
        const onReposition = () => updatePanelPosition();
        window.addEventListener('resize', onReposition);
        window.addEventListener('scroll', onReposition, true);
        return () => {
            window.removeEventListener('resize', onReposition);
            window.removeEventListener('scroll', onReposition, true);
        };
    }, [open, updatePanelPosition]);

    useEffect(() => {
        if (!open || isMobileSheet) return;

        const handlePointerMove = (event: PointerEvent) => {
            const dragState = dragStateRef.current;
            if (!dragState) return;
            const nextTop = dragState.top + (event.clientY - dragState.startY);
            const nextLeft = dragState.left + (event.clientX - dragState.startX);
            setDragPanelStyle(clampPanelPosition(nextTop, nextLeft, dragState.width));
        };

        const handlePointerUp = () => {
            dragStateRef.current = null;
        };

        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
        window.addEventListener('pointercancel', handlePointerUp);
        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            window.removeEventListener('pointerup', handlePointerUp);
            window.removeEventListener('pointercancel', handlePointerUp);
        };
    }, [isMobileSheet, open]);

    useEffect(() => {
        if (!open) return;
        const frame = window.requestAnimationFrame(() => {
            if (searchable) {
                searchRef.current?.focus();
                return;
            }
            getFocusableElements(panelRef.current)[0]?.focus();
        });
        return () => window.cancelAnimationFrame(frame);
    }, [open, searchable]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closePanel();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [closePanel, open]);

    useEffect(() => {
        if (!open || !isMobileSheet) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [isMobileSheet, open]);

    useEffect(() => {
        if (navigableCount === 0) {
            setActiveIndex(0);
            return;
        }
        setActiveIndex((current) => Math.min(current, navigableCount - 1));
    }, [navigableCount]);

    const focusOptionAt = (index: number) => {
        if (searchable && index === 0) {
            searchRef.current?.focus();
            return;
        }
        const optionIndex = searchable ? index - 1 : index;
        optionRefs.current[optionIndex]?.focus();
    };

    const handleListKeyDown = (event: ReactKeyboardEvent, index: number) => {
        if (navigableCount === 0) return;

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            const nextIndex = Math.min(index + 1, navigableCount - 1);
            setActiveIndex(nextIndex);
            focusOptionAt(nextIndex);
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            const nextIndex = Math.max(index - 1, 0);
            setActiveIndex(nextIndex);
            focusOptionAt(nextIndex);
            return;
        }
        if (event.key === 'Tab' && panelRef.current) {
            const focusable = getFocusableElements(panelRef.current);
            if (focusable.length === 0) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
                return;
            }
            if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
    };

    const handleOptionKeyDown = (
        event: ReactKeyboardEvent<HTMLButtonElement>,
        index: number,
        onToggle: () => void,
    ) => {
        handleListKeyDown(event, index);
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggle();
        }
    };

    const panelContent = (
        <>
            <div
                className={cn(
                    'flex items-center justify-between border-b border-gray-100 px-4 py-3',
                    !isMobileSheet && 'cursor-move',
                )}
                onPointerDown={(event) => {
                    if (isMobileSheet || event.button !== 0) return;
                    if ((event.target as HTMLElement).closest('button')) return;
                    const currentStyle = effectivePanelStyle;
                    if (!currentStyle) return;
                    dragStateRef.current = {
                        startX: event.clientX,
                        startY: event.clientY,
                        top: currentStyle.top,
                        left: currentStyle.left,
                        width: currentStyle.width,
                    };
                }}
            >
                <h3 className="text-[13px] font-semibold text-gray-900">{title}</h3>
                <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                    aria-label={`Close ${title} filter`}
                    onClick={closePanel}
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2">
                {searchable ? (
                    <div className="relative mb-2 px-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                        <input
                            ref={searchRef}
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'ArrowDown' && navigableCount > 0) {
                                    event.preventDefault();
                                    setActiveIndex(0);
                                    focusOptionAt(0);
                                }
                                handleListKeyDown(event, 0);
                            }}
                            placeholder={searchPlaceholder}
                            className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50/80 pl-9 pr-3 text-[13px] text-gray-900 placeholder:text-gray-400 transition-shadow focus:border-purple-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-400/30"
                            aria-label={`Search ${title}`}
                        />
                    </div>
                ) : null}

                <ul role="menu" aria-label={`${title} filter options`} className="space-y-0.5">
                    {filteredOptions.length === 0 ? (
                        <li className="px-2 py-3 text-center text-[12px] text-gray-500">No options match your search.</li>
                    ) : (
                        filteredOptions.map((option, index) => {
                            const selected = selectedValues.includes(option.value);
                            return (
                                <OptionRow
                                    key={option.value}
                                    option={option}
                                    selected={selected}
                                    active={activeIndex === index}
                                    onToggle={() => toggleValue(option.value)}
                                    optionRef={(node) => {
                                        optionRefs.current[index] = node;
                                    }}
                                    onKeyDown={(event) =>
                                        handleOptionKeyDown(event, index, () => toggleValue(option.value))
                                    }
                                />
                            );
                        })
                    )}
                </ul>
            </div>

            {isActive ? (
                <div className="border-t border-gray-100 px-4 py-3">
                    <button
                        type="button"
                        onClick={clearFilter}
                        className="w-full rounded-lg px-3 py-2 text-[12px] font-semibold text-purple-700 transition-colors hover:bg-purple-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                    >
                        {clearLabel}
                    </button>
                </div>
            ) : null}
        </>
    );

    const portal =
        open && canPortal
            ? createPortal(
                  isMobileSheet ? (
                      <>
                          <div className="fixed inset-0 z-[90] bg-slate-900/30" aria-hidden />
                          <div
                              ref={panelRef}
                              id={resolvedPanelId}
                              role="dialog"
                              aria-modal="true"
                              aria-label={`${title} filter`}
                              className="fixed inset-x-0 bottom-0 z-[91] flex max-h-[min(70vh,520px)] flex-col overflow-hidden rounded-t-2xl border border-gray-200 bg-white shadow-[0_-20px_60px_rgba(15,23,42,0.18)]"
                          >
                              {panelContent}
                          </div>
                      </>
                  ) : (
                      panelStyle && (
                          <div
                              ref={panelRef}
                              id={resolvedPanelId}
                              role="menu"
                              aria-label={`${title} filter`}
                              className="fixed z-[90] flex flex-col overflow-hidden rounded-xl border border-gray-200/80 bg-white shadow-[0_16px_48px_rgba(15,23,42,0.16)]"
                              style={{
                                  top: effectivePanelStyle?.top,
                                  left: effectivePanelStyle?.left,
                                  width: effectivePanelStyle?.width,
                                  maxHeight: effectivePanelStyle?.maxHeight,
                              }}
                          >
                              {panelContent}
                          </div>
                      )
                  ),
                  document.body,
              )
            : null;

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen((previous) => !previous)}
                className={cn(
                    'group inline-flex w-full min-w-0 items-center justify-center gap-1 leading-none text-blue-700 transition-colors hover:text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40',
                    align === 'left' && 'justify-start text-left',
                    align === 'right' && 'justify-end text-right',
                    isActive && 'font-semibold',
                    className,
                )}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? resolvedPanelId : undefined}
                aria-label={triggerLabel}
            >
                <span className="truncate">{triggerLabel}</span>
                <ChevronDown
                    className={cn(
                        'h-3 w-3 shrink-0 text-current transition-transform duration-150',
                        open && 'rotate-180',
                    )}
                    aria-hidden
                />
            </button>
            {portal}
        </>
    );
}
