'use client';

import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
    formatOwnerOptionLabel,
    getJobOwnerDisplay,
    JOB_OWNER_UNASSIGNED_LABEL,
    sortCoordinatorsAlphabetically,
} from '@/modules/jobs/jobOwnerDisplay';
import type { JobOwner } from '@/modules/jobs/services/jobsService';

export type SearchableCoordinatorSelectProps = {
    value?: JobOwner | null;
    options: JobOwner[];
    onChange: (coordinatorId: number, coordinator: JobOwner) => void;
    disabled?: boolean;
    loading?: boolean;
    saving?: boolean;
    className?: string;
    triggerClassName?: string;
    menuClassName?: string;
    ariaLabel?: string;
    align?: 'start' | 'end';
    maxMenuHeight?: number;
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
const MIN_MENU_WIDTH = 260;

function coordinatorMatchesQuery(coordinator: JobOwner, query: string): boolean {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return true;
    const label = formatOwnerOptionLabel(coordinator).toLowerCase();
    const email = (coordinator.email || '').toLowerCase();
    const first = (coordinator.first_name || '').toLowerCase();
    const last = (coordinator.last_name || '').toLowerCase();
    return (
        label.includes(normalized) ||
        email.includes(normalized) ||
        first.includes(normalized) ||
        last.includes(normalized)
    );
}

export function SearchableCoordinatorSelect({
    value = null,
    options,
    onChange,
    disabled = false,
    loading = false,
    saving = false,
    className,
    triggerClassName,
    menuClassName,
    ariaLabel = 'Candidate coordinator',
    align = 'start',
    maxMenuHeight = DEFAULT_MAX_MENU_HEIGHT,
}: SearchableCoordinatorSelectProps) {
    const listboxId = useId();
    const searchInputId = `${listboxId}-search`;
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [menuStyle, setMenuStyle] = useState<MenuPosition | null>(null);
    const canPortal = typeof document !== 'undefined';

    const sortedOptions = useMemo(() => sortCoordinatorsAlphabetically(options), [options]);
    const filteredOptions = useMemo(
        () => sortedOptions.filter((option) => coordinatorMatchesQuery(option, query)),
        [query, sortedOptions],
    );

    const display = getJobOwnerDisplay(value);
    const selectedId = value?.id ?? null;
    const isBusy = loading || saving;

    const updateMenuPosition = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;

        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING;
        const spaceAbove = rect.top - VIEWPORT_PADDING;
        const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;

        const available = openUp ? spaceAbove : spaceBelow;
        const height = Math.max(140, Math.min(maxMenuHeight, available - MENU_GAP));

        const width = Math.max(rect.width, MIN_MENU_WIDTH);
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

    const closeDropdown = useCallback(() => {
        setOpen(false);
        setQuery('');
        setMenuStyle(null);
    }, []);

    const openDropdown = useCallback(() => {
        updateMenuPosition();
        setOpen(true);
    }, [updateMenuPosition]);

    useEffect(() => {
        if (!open) return;

        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeDropdown();
                triggerRef.current?.focus();
            }
        };
        const onScroll = (event: Event) => {
            const target = event.target;
            if (menuRef.current && target instanceof Node && menuRef.current.contains(target)) return;
            closeDropdown();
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
        const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
    }, [open]);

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

    const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (disabled || isBusy) return;
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openDropdown();
        }
    };

    const handleSelect = (coordinator: JobOwner) => {
        if (coordinator.id === selectedId) {
            closeDropdown();
            return;
        }
        onChange(coordinator.id, coordinator);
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
                          'fixed z-[9999] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg',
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
                      onClick={(event) => event.stopPropagation()}
                  >
                      <div className="border-b border-gray-100 px-2 py-2">
                          <label htmlFor={searchInputId} className="sr-only">
                              Search coordinators
                          </label>
                          <div className="relative">
                              <Search
                                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
                                  aria-hidden
                              />
                              <input
                                  ref={searchRef}
                                  id={searchInputId}
                                  type="search"
                                  value={query}
                                  onChange={(event) => setQuery(event.target.value)}
                                  placeholder="Search by name or email"
                                  className="h-8 w-full rounded-md border border-gray-200 bg-gray-50 pl-7 pr-2 text-xs text-gray-900 outline-none focus:border-purple-300 focus:ring-2 focus:ring-purple-500/20"
                                  onKeyDown={(event) => event.stopPropagation()}
                              />
                          </div>
                      </div>
                      <div
                          className="overflow-y-auto overscroll-contain py-1 [-webkit-overflow-scrolling:touch]"
                          style={{ maxHeight: Math.max(96, menuStyle.maxHeight - 52) }}
                      >
                          {filteredOptions.length === 0 ? (
                              <p className="px-3 py-2 text-xs text-gray-500">No coordinators found.</p>
                          ) : (
                              filteredOptions.map((option) => {
                                  const isSelected = option.id === selectedId;
                                  return (
                                      <button
                                          key={option.id}
                                          type="button"
                                          role="option"
                                          aria-selected={isSelected}
                                          className={cn(
                                              'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-gray-900',
                                              'hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-none',
                                              isSelected && 'bg-purple-50 font-medium text-purple-900',
                                          )}
                                          onClick={() => handleSelect(option)}
                                      >
                                          <span className="min-w-0 truncate">{formatOwnerOptionLabel(option)}</span>
                                          {isSelected ? (
                                              <Check className="h-3.5 w-3.5 shrink-0 text-purple-600" aria-hidden />
                                          ) : null}
                                      </button>
                                  );
                              })
                          )}
                      </div>
                  </div>,
                  document.body,
              )
            : null;

    return (
        <div ref={rootRef} className={cn('relative inline-flex min-w-0 max-w-full', className)}>
            <button
                ref={triggerRef}
                type="button"
                disabled={disabled || isBusy}
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listboxId : undefined}
                onClick={(event) => {
                    event.stopPropagation();
                    if (disabled || isBusy) return;
                    if (open) closeDropdown();
                    else openDropdown();
                }}
                onKeyDown={handleTriggerKeyDown}
                className={cn(
                    'inline-flex w-full min-w-0 items-center justify-between gap-1 rounded-md border border-transparent px-1 py-1 text-left',
                    'text-[11px] font-medium text-gray-800 outline-none transition',
                    'hover:border-purple-200 hover:bg-purple-50/70 focus-visible:ring-2 focus-visible:ring-purple-500/30',
                    'disabled:cursor-not-allowed disabled:opacity-70',
                    triggerClassName,
                )}
            >
                <span className="min-w-0 truncate">
                    {display.isUnassigned ? JOB_OWNER_UNASSIGNED_LABEL : display.compactLabel}
                </span>
                {isBusy ? (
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
