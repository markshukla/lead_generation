'use client';

import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

export function ErrorState({
    message,
    onRetry,
    className,
}: {
    message: string;
    onRetry?: () => void;
    className?: string;
}) {
    return (
        <div
            className={cn(
                'flex flex-col items-center justify-center gap-3 rounded-xl border border-red-100 bg-red-50/50 px-6 py-10 text-center',
                className,
            )}
            role="alert"
        >
            <AlertCircle className="h-8 w-8 text-red-500" aria-hidden />
            <div>
                <p className="text-sm font-semibold text-gray-900">Something went wrong</p>
                <p className="mt-1 text-sm text-gray-600">{message}</p>
            </div>
            {onRetry ? (
                <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-gray-700 shadow-sm ring-1 ring-gray-200 transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                >
                    <RefreshCw className="h-4 w-4" aria-hidden />
                    Retry
                </button>
            ) : null}
        </div>
    );
}
