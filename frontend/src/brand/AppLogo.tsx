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

/** App lockup: mark + name + tagline. Use in dashboard sidebar and auth marketing column. */
export function AppLogo({ variant, className }: AppLogoProps) {
    if (variant === 'sidebar') {
        return (
            <Link
                href="/dashboard"
                className={cn(
                    'flex h-16 shrink-0 items-center px-5 border-b border-purple-800/50',
                    'hover:bg-purple-500/10 transition-colors',
                    className,
                )}
                aria-label="Go to overview"
            >
                <div className="flex items-center gap-2.5">
                    <div className="bg-purple-400/20 p-1.5 rounded-lg">
                        <AppLogoMark className="h-5 w-5 text-white" />
                    </div>
                    <div>
                        <div className="text-base font-bold text-white leading-tight">{BRAND.appName}</div>
                        <div className="text-[10px] text-purple-200 font-medium leading-tight">{BRAND.tagline}</div>
                    </div>
                </div>
            </Link>
        );
    }

    return (
        <div className={cn('flex items-center gap-3 mb-16', className)}>
            <div className="bg-white/20 p-2.5 rounded-xl backdrop-blur-md">
                <AppLogoMark className="h-7 w-7 text-white" />
            </div>
            <div>
                <h2 className="text-2xl font-bold tracking-tight text-white leading-tight">{BRAND.appName}</h2>
                <p className="text-purple-200 text-sm font-medium">{BRAND.tagline}</p>
            </div>
        </div>
    );
}

export { AppLogoMark };
