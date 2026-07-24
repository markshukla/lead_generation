'use client';

import { cn } from '@/lib/utils';

function Shimmer({ className }: { className?: string }) {
    return <div className={cn('animate-pulse rounded-lg bg-gray-200/80', className)} />;
}

export function BenchPoolStatsSkeleton() {
    return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
                    <Shimmer className="mb-2 h-3 w-20" />
                    <Shimmer className="h-7 w-12" />
                </div>
            ))}
        </div>
    );
}

export function BenchPoolFiltersSkeleton() {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <Shimmer className="h-10 flex-1 min-w-[200px]" />
            <Shimmer className="h-10 w-24" />
            <Shimmer className="h-10 w-28" />
            <Shimmer className="h-10 w-32" />
        </div>
    );
}

export function BenchPoolTableSkeleton({ rows = 8 }: { rows?: number }) {
    return (
        <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
            <div className="border-b border-gray-100 bg-gray-50/80 px-4 py-3">
                <Shimmer className="h-4 w-full max-w-md" />
            </div>
            <div className="divide-y divide-gray-100">
                {Array.from({ length: rows }).map((_, i) => (
                    <div key={i} className="flex items-center gap-4 px-4 py-4">
                        <Shimmer className="h-4 w-4 shrink-0 rounded" />
                        <Shimmer className="h-10 w-10 shrink-0 rounded-full" />
                        <div className="min-w-0 flex-1 space-y-2">
                            <Shimmer className="h-4 w-40" />
                            <Shimmer className="h-3 w-56" />
                        </div>
                        <Shimmer className="hidden h-6 w-20 sm:block" />
                        <Shimmer className="hidden h-6 w-16 md:block" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function DrawerSkeleton() {
    return (
        <div className="flex h-full flex-col gap-4 p-5">
            <div className="flex items-center gap-3">
                <Shimmer className="h-12 w-12 rounded-full" />
                <div className="flex-1 space-y-2">
                    <Shimmer className="h-5 w-40" />
                    <Shimmer className="h-3 w-52" />
                </div>
            </div>
            {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2 rounded-xl border border-gray-100 p-4">
                    <Shimmer className="h-4 w-28" />
                    <Shimmer className="h-3 w-full" />
                    <Shimmer className="h-3 w-3/4" />
                </div>
            ))}
        </div>
    );
}
