'use client';

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type Dispatch,
    type RefObject,
    type SetStateAction,
} from 'react';
import { createPortal } from 'react-dom';
import { Filter, RotateCcw, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
    CandidatesFilterFacets,
    type CandidateRangeFilters,
    type CandidateTextFilters,
} from '@/modules/candidates/components/CandidatesFilterFacets';
import type {
    CandidateFilterChip,
    CandidatePanelTextFilters,
} from '@/modules/candidates/utils/candidateListFilters';
import {
    countPanelFilterSelections,
    validateCandidateRangeFilters,
    candidateRangeFiltersAreInvalid,
} from '@/modules/candidates/utils/candidateListFilters';

type FilterPanelLayout = 'sidebar' | 'popover';

type PanelPosition = {
    top: number;
    left: number;
    width: number;
    maxHeight: number;
};

type PanelDraft = {
    panelText: CandidatePanelTextFilters;
    panelRange: CandidateRangeFilters;
    panelStatus: string;
};

type Props = {
    textDraft: CandidateTextFilters;
    setTextDraft: Dispatch<SetStateAction<CandidateTextFilters>>;
    rangeFilters: CandidateRangeFilters;
    updateRange: (patch: Partial<CandidateRangeFilters>) => void;
    rangeFilterErrors?: Record<string, string | undefined>;
    hasInvalidRangeFilters?: boolean;
    statusFilter: string;
    onStatusChange: (value: string) => void;
    filtersPanelOpen: boolean;
    setFiltersPanelOpen: Dispatch<SetStateAction<boolean>>;
    filterChips: CandidateFilterChip[];
    activeFilterCount: number;
    removeFilterChip: (chipId: string) => void;
    clearAllFilters: () => void;
    applyPanelFilters?: (
        panelText: CandidatePanelTextFilters,
        panelRange: CandidateRangeFilters,
        panelStatus: string,
    ) => void;
    snapshotPanelFilters?: () => PanelDraft;
    emptyPanelDraft?: () => PanelDraft;
    rangeStart?: number;
    rangeEnd?: number;
    totalCount?: number;
    /** Appended after total count in range summary (e.g. "active profiles"). */
    totalCountEntityLabel?: string;
    compact?: boolean;
    filterPanelLayout?: FilterPanelLayout;
    boundaryRef?: RefObject<HTMLElement | null>;
    repositionKey?: string | number;
    panelId?: string;
    searchPlaceholder?: string;
    extraActions?: React.ReactNode;
    showFilterButton?: boolean;
    className?: string;
    children?: React.ReactNode;
};

const PANEL_WIDTH_DESKTOP = 360;
const PANEL_WIDTH_TABLET = 320;
const PANEL_PADDING = 12;

function getBoundaryRect(boundaryRef?: RefObject<HTMLElement | null>) {
    return boundaryRef?.current?.getBoundingClientRect() ?? null;
}

function computeRightPanelPosition(boundaryRect: DOMRect, panelWidth: number): PanelPosition {
    const width = Math.min(panelWidth, Math.max(280, boundaryRect.width - PANEL_PADDING * 2));
    const top = boundaryRect.top + PANEL_PADDING;
    const left = boundaryRect.right - width - PANEL_PADDING;
    const maxHeight = Math.max(240, boundaryRect.height - PANEL_PADDING * 2);
    return { top, left, width, maxHeight };
}

function formatChipLabel(label: string): string {
    const colonIndex = label.indexOf(':');
    if (colonIndex === -1) return label;
    return `${label.slice(0, colonIndex).trim()} : ${label.slice(colonIndex + 1).trim()}`;
}

export function CandidatesListFilterToolbar({
    textDraft,
    setTextDraft,
    rangeFilters,
    updateRange,
    rangeFilterErrors = {},
    hasInvalidRangeFilters = false,
    statusFilter,
    onStatusChange,
    filtersPanelOpen,
    setFiltersPanelOpen,
    filterChips,
    activeFilterCount,
    removeFilterChip,
    clearAllFilters,
    applyPanelFilters,
    snapshotPanelFilters,
    emptyPanelDraft,
    rangeStart = 0,
    rangeEnd = 0,
    totalCount = 0,
    totalCountEntityLabel,
    compact = false,
    filterPanelLayout,
    boundaryRef,
    repositionKey,
    panelId = 'candidates-filter-panel',
    searchPlaceholder = 'Search name, email, company, skills…',
    extraActions,
    showFilterButton = true,
    className,
    children,
}: Props) {
    const resolvedLayout: FilterPanelLayout =
        filterPanelLayout ?? (compact ? 'popover' : 'sidebar');
    const usePopover = resolvedLayout === 'popover';
    const useStagedApply = usePopover && Boolean(applyPanelFilters && snapshotPanelFilters && emptyPanelDraft);

    const filterButtonRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLElement>(null);
    const panelBodyRef = useRef<HTMLDivElement>(null);
    const panelScrollTopRef = useRef(0);

    const [isMobileDrawer, setIsMobileDrawer] = useState(false);
    const [isTabletPanel, setIsTabletPanel] = useState(false);
    const [panelReady, setPanelReady] = useState(false);
    const [panelStyle, setPanelStyle] = useState<PanelPosition | null>(null);
    const [boundaryStyle, setBoundaryStyle] = useState<CSSProperties | null>(null);
    const [panelDraft, setPanelDraft] = useState<PanelDraft | null>(null);
    const canPortal = typeof document !== 'undefined';

    const updatePanelPosition = useCallback(() => {
        const boundaryRect = getBoundaryRect(boundaryRef);
        if (!boundaryRect) return;

        const width =
            isMobileDrawer
                ? boundaryRect.width - PANEL_PADDING * 2
                : isTabletPanel
                  ? PANEL_WIDTH_TABLET
                  : PANEL_WIDTH_DESKTOP;

        setBoundaryStyle({
            top: boundaryRect.top,
            left: boundaryRect.left,
            width: boundaryRect.width,
            height: boundaryRect.height,
        });
        setPanelStyle(computeRightPanelPosition(boundaryRect, width));
    }, [boundaryRef, isMobileDrawer, isTabletPanel]);

    const syncPanelDraftFromApplied = useCallback(() => {
        if (!snapshotPanelFilters) return;
        setPanelDraft(snapshotPanelFilters());
    }, [snapshotPanelFilters]);

    const closePanel = useCallback(
        (discardDraft = true) => {
            if (useStagedApply && discardDraft) {
                syncPanelDraftFromApplied();
            }
            setFiltersPanelOpen(false);
        },
        [setFiltersPanelOpen, syncPanelDraftFromApplied, useStagedApply],
    );

    const handleApplyPanel = useCallback(() => {
        if (!applyPanelFilters || !panelDraft) return;
        applyPanelFilters(panelDraft.panelText, panelDraft.panelRange, panelDraft.panelStatus);
    }, [applyPanelFilters, panelDraft]);

    const handleResetPanelDraft = useCallback(() => {
        if (!emptyPanelDraft) return;
        setPanelDraft(emptyPanelDraft());
    }, [emptyPanelDraft]);

    const draftFilterCount = useMemo(() => {
        if (!panelDraft) return 0;
        return countPanelFilterSelections({
            panelText: panelDraft.panelText,
            rangeFilters: panelDraft.panelRange,
            statusFilter: panelDraft.panelStatus,
        });
    }, [panelDraft]);

    const panelTextDraft = useMemo<CandidateTextFilters>(() => {
        if (!useStagedApply || !panelDraft) return textDraft;
        return { ...textDraft, ...panelDraft.panelText };
    }, [panelDraft, textDraft, useStagedApply]);

    const panelRangeFilters = panelDraft?.panelRange ?? rangeFilters;
    const panelStatusFilter = panelDraft?.panelStatus ?? statusFilter;

    const panelRangeFilterErrors = useMemo(
        () => validateCandidateRangeFilters(panelRangeFilters),
        [panelRangeFilters],
    );

    const panelHasInvalidRangeFilters = useMemo(
        () => candidateRangeFiltersAreInvalid(panelRangeFilters),
        [panelRangeFilters],
    );

    const activeRangeFilterErrors = useStagedApply ? panelRangeFilterErrors : rangeFilterErrors;
    const activeHasInvalidRangeFilters = useStagedApply
        ? panelHasInvalidRangeFilters
        : hasInvalidRangeFilters;

    const setPanelTextDraft = useCallback(
        (updater: SetStateAction<CandidateTextFilters>) => {
            if (!useStagedApply) {
                setTextDraft(updater);
                return;
            }
            setPanelDraft((previous) => {
                const base = previous ?? snapshotPanelFilters?.() ?? {
                    panelText: {
                        full_name: textDraft.full_name,
                        designation: textDraft.designation,
                        skill: textDraft.skill,
                        notice_period: textDraft.notice_period,
                    },
                    panelRange: { ...rangeFilters },
                    panelStatus: statusFilter,
                };
                const nextText =
                    typeof updater === 'function'
                        ? updater({ ...textDraft, ...base.panelText })
                        : updater;
                return {
                    ...base,
                    panelText: {
                        full_name: nextText.full_name,
                        designation: nextText.designation,
                        skill: nextText.skill,
                        notice_period: nextText.notice_period,
                    },
                };
            });
        },
        [rangeFilters, snapshotPanelFilters, statusFilter, setTextDraft, textDraft, useStagedApply],
    );

    const setPanelRange = useCallback(
        (patch: Partial<CandidateRangeFilters>) => {
            if (!useStagedApply) {
                updateRange(patch);
                return;
            }
            setPanelDraft((previous) => {
                const base = previous ?? snapshotPanelFilters?.() ?? {
                    panelText: {
                        full_name: textDraft.full_name,
                        designation: textDraft.designation,
                        skill: textDraft.skill,
                        notice_period: textDraft.notice_period,
                    },
                    panelRange: { ...rangeFilters },
                    panelStatus: statusFilter,
                };
                return {
                    ...base,
                    panelRange: { ...base.panelRange, ...patch },
                };
            });
        },
        [rangeFilters, snapshotPanelFilters, statusFilter, textDraft, updateRange, useStagedApply],
    );

    const setPanelStatus = useCallback(
        (value: string) => {
            if (!useStagedApply) {
                onStatusChange(value);
                return;
            }
            setPanelDraft((previous) => {
                const base = previous ?? snapshotPanelFilters?.() ?? {
                    panelText: {
                        full_name: textDraft.full_name,
                        designation: textDraft.designation,
                        skill: textDraft.skill,
                        notice_period: textDraft.notice_period,
                    },
                    panelRange: { ...rangeFilters },
                    panelStatus: statusFilter,
                };
                return { ...base, panelStatus: value };
            });
        },
        [onStatusChange, rangeFilters, snapshotPanelFilters, statusFilter, textDraft, useStagedApply],
    );

    useEffect(() => {
        if (!usePopover) return;
        const mobileQuery = window.matchMedia('(max-width: 767px)');
        const tabletQuery = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
        const sync = () => {
            setIsMobileDrawer(mobileQuery.matches);
            setIsTabletPanel(tabletQuery.matches);
        };
        sync();
        mobileQuery.addEventListener('change', sync);
        tabletQuery.addEventListener('change', sync);
        return () => {
            mobileQuery.removeEventListener('change', sync);
            tabletQuery.removeEventListener('change', sync);
        };
    }, [usePopover]);

    useEffect(() => {
        if (filtersPanelOpen && useStagedApply) {
            syncPanelDraftFromApplied();
        }
    }, [filtersPanelOpen, syncPanelDraftFromApplied, useStagedApply]);

    useEffect(() => {
        if (!usePopover || !filtersPanelOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') closePanel(true);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [closePanel, filtersPanelOpen, usePopover]);

    useEffect(() => {
        if (!filtersPanelOpen || !usePopover) {
            setPanelReady(false);
            return;
        }

        updatePanelPosition();
        const frame = window.requestAnimationFrame(() => setPanelReady(true));

        const onReposition = () => updatePanelPosition();
        window.addEventListener('resize', onReposition);
        window.addEventListener('scroll', onReposition, true);

        return () => {
            window.cancelAnimationFrame(frame);
            window.removeEventListener('resize', onReposition);
            window.removeEventListener('scroll', onReposition, true);
        };
    }, [filtersPanelOpen, isMobileDrawer, isTabletPanel, repositionKey, updatePanelPosition, usePopover]);

    useEffect(() => {
        if (!filtersPanelOpen || !usePopover) return;

        const onPointerDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (filterButtonRef.current?.contains(target)) return;
            if (panelRef.current?.contains(target)) return;
            closePanel(true);
        };

        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [closePanel, filtersPanelOpen, usePopover]);

    const handlePanelScroll = useCallback(() => {
        if (panelBodyRef.current) {
            panelScrollTopRef.current = panelBodyRef.current.scrollTop;
        }
    }, []);

    useEffect(() => {
        if (filtersPanelOpen && panelBodyRef.current) {
            panelBodyRef.current.scrollTop = panelScrollTopRef.current;
        }
    }, [filtersPanelOpen]);

    useEffect(() => {
        if (usePopover || !filtersPanelOpen) return;

        const mediaQuery = window.matchMedia('(max-width: 767px)');
        if (!mediaQuery.matches) return;

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [filtersPanelOpen, usePopover]);

    useEffect(() => {
        if (usePopover || !filtersPanelOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setFiltersPanelOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [filtersPanelOpen, setFiltersPanelOpen, usePopover]);

    useEffect(() => {
        if (!usePopover || !filtersPanelOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closePanel(true);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [closePanel, filtersPanelOpen, usePopover]);

    const sidebarHeader = (
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-3 py-2.5">
            <h2 className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Filters</h2>
            <button
                type="button"
                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
                aria-label="Close filters"
                onClick={() => setFiltersPanelOpen(false)}
            >
                <X className="h-4 w-4" />
            </button>
        </div>
    );

    const premiumHeader = (
        <div className="shrink-0 border-b border-gray-100 bg-white px-5 pb-4 pt-5">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold tracking-tight text-gray-900">Filters</h2>
                    <p className="mt-1 text-[12px] leading-relaxed text-gray-500">Refine candidate results</p>
                </div>
                <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                    aria-label="Close filters"
                    onClick={() => closePanel(true)}
                >
                    <X className="h-4 w-4" />
                </button>
            </div>
            {useStagedApply ? (
                <button
                    type="button"
                    onClick={handleResetPanelDraft}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-semibold text-purple-700 transition-colors hover:bg-purple-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset Filters
                </button>
            ) : null}
        </div>
    );

    const premiumFooter = (
        <div className="shrink-0 border-t border-gray-100 bg-white/95 px-5 py-4 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur-sm">
            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={() => closePanel(true)}
                    className="inline-flex h-10 flex-1 items-center justify-center rounded-xl border border-gray-200 bg-white px-4 text-[13px] font-semibold text-gray-700 transition-all duration-150 hover:border-gray-300 hover:bg-gray-50 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={handleApplyPanel}
                    disabled={activeHasInvalidRangeFilters}
                    className="inline-flex h-10 flex-[1.2] items-center justify-center rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 px-4 text-[13px] font-semibold text-white shadow-sm transition-all duration-150 hover:from-purple-700 hover:to-purple-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                    Apply Filters{draftFilterCount > 0 ? ` (${draftFilterCount})` : ''}
                </button>
            </div>
        </div>
    );

    const renderPanelBody = (premium: boolean) => (
        <div
            ref={panelBodyRef}
            className={cn(
                'min-h-0 flex-1 overflow-y-auto overscroll-contain',
                premium ? 'px-4 py-2' : 'px-2 py-2 sm:px-3',
            )}
            onScroll={handlePanelScroll}
        >
            <CandidatesFilterFacets
                variant={premium ? 'premium' : 'default'}
                textDraft={premium ? panelTextDraft : textDraft}
                setTextDraft={premium ? setPanelTextDraft : setTextDraft}
                rangeFilters={premium ? panelRangeFilters : rangeFilters}
                updateRange={updateRange}
                onRangeChange={premium ? setPanelRange : undefined}
                statusFilter={premium ? panelStatusFilter : statusFilter}
                onStatusChange={premium ? setPanelStatus : onStatusChange}
                rangeFilterErrors={activeRangeFilterErrors}
            />
        </div>
    );

    const sidebarPanel =
        filtersPanelOpen && !usePopover ? (
            <>
                <div
                    className="fixed inset-0 z-[95] bg-black/40 md:hidden"
                    aria-hidden
                    onClick={() => setFiltersPanelOpen(false)}
                />
                <aside
                    ref={panelRef}
                    id={panelId}
                    className={cn(
                        'flex min-h-0 flex-col border-gray-100 bg-[#FAFBFC]',
                        'fixed inset-y-0 left-0 z-[100] w-[min(100vw-1rem,320px)] border-r shadow-xl',
                        'md:relative md:inset-auto md:z-auto md:h-auto md:w-[260px] md:max-w-[min(260px,32vw)] md:shrink-0 md:shadow-none',
                    )}
                >
                    {sidebarHeader}
                    {renderPanelBody(false)}
                </aside>
            </>
        ) : null;

    const popoverPanel =
        usePopover && filtersPanelOpen && canPortal && boundaryStyle && panelStyle
            ? createPortal(
                  <>
                      <div
                          className={cn(
                              'fixed z-[80] bg-slate-900/10 transition-opacity duration-200',
                              panelReady ? 'opacity-100' : 'opacity-0',
                          )}
                          style={boundaryStyle}
                          aria-hidden
                          onClick={() => closePanel(true)}
                      />
                      <aside
                          ref={panelRef}
                          id={panelId}
                          role="dialog"
                          aria-modal="true"
                          aria-label="Candidate filters"
                          className={cn(
                              'fixed z-[81] flex flex-col overflow-hidden border border-gray-200/80 bg-white',
                              'shadow-[0_20px_60px_rgba(15,23,42,0.18)] transition-[opacity,transform] duration-200 ease-out',
                              panelReady
                                  ? 'translate-x-0 opacity-100'
                                  : 'pointer-events-none translate-x-3 opacity-0',
                              isMobileDrawer ? 'rounded-none' : 'rounded-2xl',
                          )}
                          style={
                              isMobileDrawer
                                  ? {
                                        ...boundaryStyle,
                                        width: boundaryStyle.width,
                                        height: boundaryStyle.height,
                                    }
                                  : {
                                        top: panelStyle.top,
                                        left: panelStyle.left,
                                        width: panelStyle.width,
                                        maxHeight: panelStyle.maxHeight,
                                        height: panelStyle.maxHeight,
                                    }
                          }
                          onClick={(event) => event.stopPropagation()}
                      >
                          {premiumHeader}
                          {renderPanelBody(true)}
                          {useStagedApply ? premiumFooter : null}
                      </aside>
                  </>,
                  document.body,
              )
            : null;

    return (
        <div
            className={cn(
                'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
                !usePopover && filtersPanelOpen ? 'md:flex-row' : 'flex-col',
                className,
            )}
        >
            {sidebarPanel}
            {popoverPanel}

            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <div
                    className={cn(
                        'relative shrink-0 border-b border-gray-100',
                        compact ? 'px-2 py-2.5 sm:px-3' : 'px-3 py-3 sm:px-4',
                    )}
                >
                    <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <div className="relative min-w-0 flex-1 basis-[min(100%,12rem)] max-w-lg">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                            <input
                                type="text"
                                placeholder={searchPlaceholder}
                                className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50/80 pl-9 pr-3 text-[13px] text-gray-900 placeholder:text-gray-400 transition-shadow focus:border-purple-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-400/30"
                                value={textDraft.search}
                                onChange={(event) => setTextDraft((draft) => ({ ...draft, search: event.target.value }))}
                            />
                        </div>
                        <p className="shrink-0 text-[12px] text-gray-500">
                            Showing{' '}
                            <span className="font-semibold text-gray-700">
                                {rangeStart}
                                {totalCount > 0 ? `–${rangeEnd}` : ''}
                            </span>{' '}
                            of <span className="font-semibold text-gray-700">{totalCount}</span>
                            {totalCountEntityLabel ? ` ${totalCountEntityLabel}` : ''}
                        </p>
                        <div className="ml-auto flex shrink-0 items-center gap-2">
                            {showFilterButton && activeFilterCount > 0 ? (
                                <span className="hidden text-[12px] font-medium text-purple-700 sm:inline">
                                    {activeFilterCount} {activeFilterCount === 1 ? 'filter' : 'filters'} applied
                                </span>
                            ) : null}
                            {showFilterButton ? (
                                <button
                                    ref={filterButtonRef}
                                    type="button"
                                    onClick={() => setFiltersPanelOpen((open) => !open)}
                                    className={cn(
                                        'inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-[13px] font-medium transition-all duration-150',
                                        filtersPanelOpen
                                            ? 'border-purple-300 bg-purple-50 text-purple-800 shadow-sm'
                                            : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50 hover:shadow-sm',
                                    )}
                                    aria-expanded={filtersPanelOpen}
                                    aria-controls={panelId}
                                    aria-haspopup="dialog"
                                >
                                    <Filter className="h-3.5 w-3.5" />
                                    <span>Filters</span>
                                    {activeFilterCount > 0 ? (
                                        <span className="text-[12px] font-semibold text-purple-700">
                                            ({activeFilterCount} Applied)
                                        </span>
                                    ) : null}
                                </button>
                            ) : null}
                            {extraActions}
                        </div>
                    </div>
                    {filterChips.length > 0 ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-dashed border-gray-100 pt-3">
                            {filterChips.map((chip) => (
                                <span
                                    key={chip.id}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-purple-200/80 bg-purple-50/90 pl-3 pr-1.5 py-1 text-[12px] font-medium text-purple-900 shadow-sm"
                                >
                                    <span className="min-w-0 truncate">{formatChipLabel(chip.label)}</span>
                                    <button
                                        type="button"
                                        className="shrink-0 rounded-full p-0.5 text-purple-600 transition-colors hover:bg-purple-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                                        title={`Remove ${chip.label}`}
                                        aria-label={`Remove filter ${chip.label}`}
                                        onClick={() => removeFilterChip(chip.id)}
                                    >
                                        <X className="h-3 w-3" />
                                    </button>
                                </span>
                            ))}
                            <button
                                type="button"
                                onClick={clearAllFilters}
                                className="text-[12px] font-semibold text-purple-700 transition-colors hover:text-purple-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/40"
                            >
                                Clear All
                            </button>
                        </div>
                    ) : null}
                </div>
                {children}
            </div>
        </div>
    );
}
