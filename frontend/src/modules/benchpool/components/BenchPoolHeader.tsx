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
                <h1 className="text-2xl font-bold tracking-tight text-[#31115F] sm:text-3xl">Bench Pool</h1>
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
                    className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:opacity-50"
                >
                    <RefreshCw className={cn('h-4 w-4', isRefreshing && 'animate-spin')} aria-hidden />
                    Refresh
                </button>
                <ComingSoonButton icon={<Upload className="h-4 w-4" aria-hidden />}>Import</ComingSoonButton>
                <ComingSoonButton icon={<Download className="h-4 w-4" aria-hidden />}>Export</ComingSoonButton>
                <button
                    type="button"
                    onClick={onAdd}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#6D28D9] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2"
                >
                    <Plus className="h-4 w-4" aria-hidden />
                    Add Candidate
                </button>
            </div>
        </div>
    );
}
