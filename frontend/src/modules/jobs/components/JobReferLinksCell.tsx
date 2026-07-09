'use client';

import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isRenderableJobReferLink } from '@/modules/jobs/validation/jobReferLinkValidation';

function displayLinkLabel(url: string): string {
    try {
        const parsed = new URL(url);
        const path = parsed.pathname === '/' ? '' : parsed.pathname;
        const label = `${parsed.hostname}${path}`;
        return label.length > 36 ? `${label.slice(0, 33)}…` : label;
    } catch {
        return url.length > 36 ? `${url.slice(0, 33)}…` : url;
    }
}

type Props = {
    links?: string[];
    onManage?: () => void;
};

export function JobReferLinksCell({ links = [], onManage }: Props) {
    const safeLinks = (links ?? []).filter(isRenderableJobReferLink);
    const visible = safeLinks.slice(0, 2);
    const extraCount = Math.max(0, safeLinks.length - visible.length);

    if (safeLinks.length === 0) {
        return (
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onManage?.();
                }}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    onManage?.();
                }}
                className="text-[12px] text-slate-400 hover:text-slate-600"
                title="Add job refer links"
                aria-label="Add job refer links"
            >
                —
            </button>
        );
    }

    return (
        <div
            className="flex min-w-0 flex-col gap-0.5"
            onDoubleClick={(e) => {
                e.stopPropagation();
                onManage?.();
            }}
        >
            {visible.map((link) => (
                <a
                    key={link}
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={link}
                    onClick={(e) => e.stopPropagation()}
                    className={cn(
                        'inline-flex max-w-full items-center gap-1 text-[12px] text-purple-700 hover:text-purple-900',
                    )}
                >
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                    <span className="truncate">{displayLinkLabel(link)}</span>
                </a>
            ))}
            {extraCount > 0 ? (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onManage?.();
                    }}
                    className="w-fit rounded px-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={`Manage ${extraCount} more job refer links`}
                >
                    +{extraCount} more
                </button>
            ) : (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onManage?.();
                    }}
                    className="w-fit text-[11px] text-slate-400 hover:text-slate-600"
                    aria-label="Manage job refer links"
                >
                    Manage
                </button>
            )}
        </div>
    );
}
