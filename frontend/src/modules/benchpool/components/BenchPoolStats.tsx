'use client';

import {
    Users,
    UserCheck,
    FileWarning,
    Briefcase,
    Sparkles,
} from 'lucide-react';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { cn } from '@/lib/utils';

type StatCard = {
    label: string;
    value: number;
    icon: typeof Users;
    accent: string;
    iconBg: string;
};

function computeStats(candidates: BenchPoolCandidate[], totalCount: number) {
    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const readyStatuses = new Set(['shortlisted', 'offer', 'submitted']);
    const openStatuses = new Set(['new', 'contacted', 'responded', 'screening']);

    let withResume = 0;
    let missingResume = 0;
    let readyToPlace = 0;
    let openToWork = 0;
    let recentlyAdded = 0;

    for (const c of candidates) {
        if (c.resume) withResume += 1;
        else missingResume += 1;
        if (readyStatuses.has(c.status)) readyToPlace += 1;
        if (openStatuses.has(c.status)) openToWork += 1;
        if (c.created_at && new Date(c.created_at).getTime() >= weekAgo) recentlyAdded += 1;
    }

    return {
        total: totalCount,
        withResume,
        missingResume,
        readyToPlace,
        openToWork,
        recentlyAdded,
        isPageScoped: candidates.length < totalCount,
    };
}

export function BenchPoolStats({
    candidates,
    totalCount,
    className,
}: {
    candidates: BenchPoolCandidate[];
    totalCount: number;
    className?: string;
}) {
    const stats = computeStats(candidates, totalCount);

    const cards: StatCard[] = [
        {
            label: 'Total Candidates',
            value: stats.total,
            icon: Users,
            accent: 'text-[var(--accent)]',
            iconBg: 'bg-[var(--accent-soft)] text-[var(--accent)]',
        },
        {
            label: 'Ready to Place',
            value: stats.readyToPlace,
            icon: UserCheck,
            accent: 'text-emerald-700',
            iconBg: 'bg-emerald-50 text-emerald-600',
        },
        {
            label: 'Missing Resume',
            value: stats.missingResume,
            icon: FileWarning,
            accent: 'text-amber-700',
            iconBg: 'bg-amber-50 text-amber-600',
        },
        {
            label: 'Open to Work',
            value: stats.openToWork,
            icon: Briefcase,
            accent: 'text-blue-700',
            iconBg: 'bg-blue-50 text-blue-600',
        },
        {
            label: 'Recently Added',
            value: stats.recentlyAdded,
            icon: Sparkles,
            accent: 'text-violet-700',
            iconBg: 'bg-violet-50 text-violet-600',
        },
    ];

    return (
        <div className={cn('space-y-2', className)}>
            {stats.isPageScoped ? (
                <p className="text-xs text-gray-400">
                    Secondary metrics reflect the current page view
                </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {cards.map((card) => (
                    <div
                        key={card.label}
                        className="group rounded-xl border border-gray-100 bg-white p-4 shadow-sm transition hover:shadow-md"
                    >
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <p className="text-xs font-medium text-gray-500">{card.label}</p>
                                <p className={cn('mt-1 text-2xl font-bold tabular-nums', card.accent)}>
                                    {card.value.toLocaleString()}
                                </p>
                            </div>
                            <div
                                className={cn(
                                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition group-hover:scale-105',
                                    card.iconBg,
                                )}
                            >
                                <card.icon className="h-4 w-4" aria-hidden />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
