'use client';

import { Plus, RefreshCw, Upload, Download } from 'lucide-react';
import { ComingSoonButton } from '@/modules/benchpool/components/ComingSoonButton';
import { cn } from '@/lib/utils';

export function BenchPoolHeader({
    totalCount,
    lastSync,
    onRefresh,
    onAdd,
    isRefreshing,
}: {
    totalCount: number;
    lastSync?: string | null;
    onRefresh: () => void;
    onAdd: () => void;
    isRefreshing?: boolean;
}) {
    return (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-[var(--text-strong)]">Bench Pool</h1>
                <p className="mt-1 text-sm text-gray-500">
                    {totalCount.toLocaleString()} candidate{totalCount === 1 ? '' : 's'}
                    {lastSync ? (
                        <>
                            {' '}
                            · Last sync{' '}
                            <time dateTime={lastSync}>{new Date(lastSync).toLocaleString()}</time>
                        </>
                    ) : null}
                </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={onRefresh}
                    disabled={isRefreshing}
                    aria-label="Refresh bench pool"
                    className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 h-9 text-xs font-semibold text-[var(--text)] shadow-2xs transition hover:bg-[var(--surface-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50"
                >
                    <RefreshCw className={cn('h-4 w-4', isRefreshing && 'animate-spin')} aria-hidden />
                    Refresh
                </button>
                <ComingSoonButton icon={<Upload className="h-4 w-4" aria-hidden />}>Import</ComingSoonButton>
                <ComingSoonButton icon={<Download className="h-4 w-4" aria-hidden />}>Export</ComingSoonButton>
                <button
                    type="button"
                    onClick={onAdd}
                    className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--accent)] px-3.5 h-9 text-xs font-semibold text-[var(--text-inverse)] shadow-2xs transition hover:bg-[var(--accent-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
                >
                    <Plus className="h-4 w-4" aria-hidden />
                    Add Candidate
                </button>
            </div>
        </div>
    );
}
