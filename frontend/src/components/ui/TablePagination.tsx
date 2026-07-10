'use client';

import { getPaginationRange, getVisiblePageNumbers } from '@/lib/paginationUtils';

export type TablePaginationProps = {
    currentPage: number;
    totalCount: number;
    pageSize: number;
    onPageChange: (page: number) => void;
    /** e.g. "candidates", "clients", "jobs" — appended after the total count */
    entityLabel?: string;
    isLoading?: boolean;
    isFetching?: boolean;
    className?: string;
};

export function TablePagination({
    currentPage,
    totalCount,
    pageSize,
    onPageChange,
    entityLabel,
    isLoading = false,
    isFetching = false,
    className = '',
}: TablePaginationProps) {
    const busy = isLoading || isFetching;
    const { rangeStart, rangeEnd, totalPages } = getPaginationRange(currentPage, pageSize, totalCount);
    const pages = getVisiblePageNumbers(currentPage, totalPages);

    return (
        <div
            className={`flex shrink-0 items-center justify-between border-t border-gray-100 bg-white px-4 py-3 ${className}`.trim()}
        >
            <p className="text-[12px] text-gray-500">
                Showing{' '}
                <span className="font-semibold text-gray-700">
                    {rangeStart}
                    {totalCount > 0 ? `–${rangeEnd}` : ''}
                </span>{' '}
                of <span className="font-semibold text-gray-700">{totalCount}</span>
                {entityLabel ? ` ${entityLabel}` : ''}
            </p>
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    disabled={currentPage === 1 || busy}
                    onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                    className="h-7 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                >
                    Previous
                </button>
                {pages.map((page) => (
                    <button
                        type="button"
                        key={page}
                        disabled={busy}
                        onClick={() => onPageChange(page)}
                        className={`flex h-7 w-7 items-center justify-center rounded-lg text-[12px] font-bold transition-colors ${
                            page === currentPage
                                ? 'bg-[#7C3AED] text-white'
                                : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                        }`}
                    >
                        {page}
                    </button>
                ))}
                <button
                    type="button"
                    disabled={currentPage === totalPages || busy}
                    onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
                    className="h-7 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                >
                    Next
                </button>
            </div>
        </div>
    );
}
