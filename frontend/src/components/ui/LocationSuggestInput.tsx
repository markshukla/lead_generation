'use client';

import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { locationService, type LocationSuggestion } from '@/modules/master/services/locationService';
import { cn } from '@/lib/utils';

export type LocationSuggestInputProps = {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    className?: string;
    error?: string;
    disabled?: boolean;
};

type PanelPosition = {
    top: number;
    left: number;
    width: number;
    maxHeight: number;
};

const PANEL_GAP = 4;
const VIEWPORT_PADDING = 8;
const DEFAULT_MAX_PANEL_HEIGHT = 176;

export function LocationSuggestInput({
    value,
    onChange,
    placeholder,
    className,
    error,
    disabled = false,
}: LocationSuggestInputProps) {
    const [open, setOpen] = useState(false);
    const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
    const [loading, setLoading] = useState(false);
    const [highlightIndex, setHighlightIndex] = useState(-1);
    const [panelStyle, setPanelStyle] = useState<PanelPosition | null>(null);
    const wrapRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const panelRef = useRef<HTMLUListElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const canPortal = typeof document !== 'undefined';

    const updatePanelPosition = useCallback(() => {
        const input = inputRef.current;
        if (!input) return;

        const rect = input.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PADDING;
        const maxHeight = Math.max(96, Math.min(DEFAULT_MAX_PANEL_HEIGHT, spaceBelow - PANEL_GAP));

        setPanelStyle({
            top: rect.bottom + PANEL_GAP,
            left: rect.left,
            width: rect.width,
            maxHeight,
        });
    }, []);

    const closePanel = useCallback(() => {
        setOpen(false);
        setHighlightIndex(-1);
        setPanelStyle(null);
    }, []);

    useEffect(() => {
        const onDoc = (event: MouseEvent) => {
            const target = event.target as Node;
            if (wrapRef.current?.contains(target) || panelRef.current?.contains(target)) return;
            closePanel();
        };
        document.addEventListener('mousedown', onDoc);
        return () => document.removeEventListener('mousedown', onDoc);
    }, [closePanel]);

    useEffect(() => {
        const q = value.trim();
        if (q.length < 2) {
            abortRef.current?.abort();
            abortRef.current = null;
            setSuggestions([]);
            setLoading(false);
            setHighlightIndex(-1);
            return;
        }

        abortRef.current?.abort();
        const ac = new AbortController();
        abortRef.current = ac;
        const timer = window.setTimeout(() => {
            setOpen(true);
            updatePanelPosition();
            setLoading(true);
            void locationService
                .searchLocations(q, { signal: ac.signal, limit: 10 })
                .then((list) => {
                    if (!ac.signal.aborted) {
                        setSuggestions(list);
                        setHighlightIndex(-1);
                        updatePanelPosition();
                    }
                })
                .catch(() => {
                    if (!ac.signal.aborted) setSuggestions([]);
                })
                .finally(() => {
                    if (!ac.signal.aborted) setLoading(false);
                });
        }, 280);

        return () => {
            window.clearTimeout(timer);
            ac.abort();
        };
    }, [updatePanelPosition, value]);

    useEffect(() => {
        if (!open) return;

        const onScroll = (event: Event) => {
            const target = event.target;
            if (panelRef.current && target instanceof Node && panelRef.current.contains(target)) return;
            closePanel();
        };

        window.addEventListener('resize', updatePanelPosition);
        window.addEventListener('scroll', onScroll, true);
        return () => {
            window.removeEventListener('resize', updatePanelPosition);
            window.removeEventListener('scroll', onScroll, true);
        };
    }, [closePanel, open, updatePanelPosition]);

    const trimmedQuery = value.trim();
    const visibleSuggestions = trimmedQuery.length >= 2 ? suggestions : [];
    const showPanel = open && trimmedQuery.length >= 2 && (loading || visibleSuggestions.length > 0);

    const selectSuggestion = (label: string) => {
        onChange(label);
        closePanel();
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (!showPanel || visibleSuggestions.length === 0) {
            if (event.key === 'Escape') closePanel();
            return;
        }

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setHighlightIndex((prev) => (prev + 1) % visibleSuggestions.length);
            return;
        }

        if (event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlightIndex((prev) =>
                prev <= 0 ? visibleSuggestions.length - 1 : prev - 1,
            );
            return;
        }

        if (event.key === 'Enter' && highlightIndex >= 0) {
            event.preventDefault();
            const selected = visibleSuggestions[highlightIndex];
            if (selected) selectSuggestion(selected.label);
            return;
        }

        if (event.key === 'Escape') {
            event.preventDefault();
            closePanel();
        }
    };

    const panel =
        showPanel && canPortal && panelStyle
            ? createPortal(
                  <ul
                      ref={panelRef}
                      className="fixed z-[9999] overflow-auto rounded-lg border border-gray-200 bg-white py-1 text-[12px] shadow-lg"
                      role="listbox"
                      style={
                          {
                              top: panelStyle.top,
                              left: panelStyle.left,
                              width: panelStyle.width,
                              maxHeight: panelStyle.maxHeight,
                          } satisfies CSSProperties
                      }
                      onMouseDown={(event) => event.preventDefault()}
                  >
                      {loading && visibleSuggestions.length === 0 ? (
                          <li className="px-2.5 py-2 text-gray-400">Searching…</li>
                      ) : null}
                      {visibleSuggestions.map((suggestion, index) => (
                          <li key={suggestion.id} role="option" aria-selected={highlightIndex === index}>
                              <button
                                  type="button"
                                  className={cn(
                                      'w-full px-2.5 py-1.5 text-left text-gray-800 hover:bg-purple-50',
                                      highlightIndex === index && 'bg-purple-50',
                                  )}
                                  onClick={() => selectSuggestion(suggestion.label)}
                              >
                                  {suggestion.label}
                              </button>
                          </li>
                      ))}
                  </ul>,
                  document.body,
              )
            : null;

    return (
        <div ref={wrapRef} className="relative">
            <input
                ref={inputRef}
                type="text"
                value={value}
                disabled={disabled}
                onChange={(event) => {
                    onChange(event.target.value);
                    setOpen(true);
                    updatePanelPosition();
                }}
                onFocus={() => {
                    setOpen(true);
                    updatePanelPosition();
                }}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                autoComplete="off"
                className={cn(className, error && 'border-red-400 focus:ring-red-400')}
            />
            {error ? <p className="mt-0.5 text-xs text-red-500">{error}</p> : null}
            {panel}
        </div>
    );
}
