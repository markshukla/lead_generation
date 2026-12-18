import Link from 'next/link';
import { cn } from '@/lib/utils';
import { BRAND } from './brand.config';

function AppLogoMark({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
        </svg>
    );
}

type AppLogoProps = { variant: 'sidebar' | 'auth'; className?: string };

/** App lockup: mark + name + tagline. Matches corely clean surface lockup in sidebar and dark lockup on auth. */
export function AppLogo({ variant, className }: AppLogoProps) {
    if (variant === 'sidebar') {
        return (
            <Link
                href="/dashboard"
                className={cn(
                    'flex min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] transition-opacity hover:opacity-90',
                    className,
                )}
                aria-label="Go to overview"
            >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent)] text-[var(--text-inverse)] shadow-xs">
                    <AppLogoMark className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-[var(--text-strong)] leading-tight">{BRAND.appName}</div>
                    <div className="truncate text-[10px] font-medium text-[var(--text-subtle)] leading-tight">{BRAND.tagline}</div>
                </div>
            </Link>
        );
    }

    return (
        <div className={cn('flex items-center gap-3', className)}>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent)] text-white shadow-sm">
                <AppLogoMark className="h-5 w-5" />
            </div>
            <div>
                <h2 className="text-xl font-bold tracking-tight text-white leading-tight">{BRAND.appName}</h2>
                <p className="text-xs font-medium text-zinc-300">{BRAND.tagline}</p>
            </div>
        </div>
    );
}

export { AppLogoMark };
