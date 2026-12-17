'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, Briefcase, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
    { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    { href: '/candidates', label: 'Candidates', icon: Users },
    { href: '/jobs', label: 'Jobs', icon: Briefcase },
    { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function MobileBottomNav() {
    const pathname = usePathname();

    return (
        <nav
            aria-label="Mobile Bottom Navigation"
            className="relative z-30 shrink-0 w-full h-16 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] grid grid-cols-4 items-center md:hidden px-2 shadow-[0_-4px_24px_rgba(0,0,0,0.06)] select-none pb-[env(safe-area-inset-bottom)]"
        >
            {NAV_ITEMS.map((item) => {
                const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                    <Link
                        key={item.href}
                        href={item.href}
                        className="group flex flex-col items-center justify-center h-full w-full py-1.5 transition-all select-none active:scale-95"
                    >
                        <div className="relative flex items-center justify-center mb-0.5">
                            <div
                                className={cn(
                                    'flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200',
                                    isActive
                                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                                        : 'text-[var(--text-muted)] group-hover:text-[var(--text-strong)] group-hover:bg-[var(--surface-muted)]',
                                )}
                            >
                                <Icon className="h-5 w-5 stroke-[2]" />
                            </div>
                        </div>
                        <span
                            className={cn(
                                'text-[11px] leading-tight truncate max-w-full tracking-tight transition-colors',
                                isActive
                                    ? 'font-bold text-[var(--accent)]'
                                    : 'font-medium text-[var(--text-muted)] group-hover:text-[var(--text-strong)]',
                            )}
                        >
                            {item.label}
                        </span>
                    </Link>
                );
            })}
        </nav>
    );
}
