'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useProfile } from '@/hooks/useProfile';
import {
    LayoutDashboard,
    Users,
    Briefcase,
    BriefcaseBusiness,
    Calendar,
    CalendarDays,
    Target,
    UserCircle2,
    UsersRound,
    BarChart2,
    Settings,
    Plug,
    PanelLeftClose,
    PanelLeftOpen,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { AppLogo, OutlookBrandIcon, WhatsAppBrandIcon } from '@/brand';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import { useWhatsAppUnreadCount } from '@/hooks/useWhatsAppUnreadCount';
import { authService } from '@/modules/auth/services/authService';
import { getApiError } from '@/lib/apiUtils';

const workspaceNavigation = [
    { name: 'Overview', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Candidates', href: '/candidates', icon: Users, disabled: true },
    { name: 'Jobs', href: '/jobs', icon: Briefcase, disabled: true },
    { name: 'Clients', href: '/leads', icon: Target, disabled: true },
    // Opens BDMRecruitScrapper through the SSO handoff (a button, not a link).
    { name: 'Recruiter Pro', href: '/benchpool', icon: UsersRound, launchesNewApp: true },
    { name: 'Job Benchpool', href: '/job-benchpool', icon: BriefcaseBusiness, disabled: true },
] as const;

const operationsNavigation = [
    { name: 'Interviews', href: '/interviews', icon: Calendar },
    { name: 'Calendar', href: '/calendar', icon: CalendarDays },
    { name: 'Freelancers', href: '/freelancers', icon: UserCircle2 },
    { name: 'Integration', href: '/integration', icon: Plug },
] as const;

/** Official brand colour SVGs (see `@/brand`). */
const connectNavigation = [
    { name: 'WhatsApp', href: '/whatsapp', icon: WhatsAppBrandIcon, isBrand: true as const },
    { name: 'Outlook', href: '/outlook', icon: OutlookBrandIcon, isBrand: true as const },
] as const;

const adminNavigation = [
    { name: 'Reports', href: '/reports', icon: BarChart2 },
    { name: 'Settings', href: '/settings', icon: Settings },
] as const;

type SidebarItem =
    | (typeof workspaceNavigation)[number]
    | (typeof operationsNavigation)[number]
    | (typeof connectNavigation)[number]
    | (typeof adminNavigation)[number]
    | {
name: string;
href: string;
icon: typeof WhatsAppBrandIcon | typeof OutlookBrandIcon;
isBrand: true;
      };

function SidebarNavLink({
    item,
    pathname,
    isOpen,
    badgeCount,
    onBenchpoolClick,
    benchpoolLoading,
}: {
    item: SidebarItem;
    pathname: string;
    isOpen: boolean;
    badgeCount?: number;
    onBenchpoolClick?: () => void;
    benchpoolLoading?: boolean;
}) {
    const isBenchpool = 'launchesNewApp' in item && item.launchesNewApp;
    const isDisabled = 'disabled' in item && Boolean(item.disabled);
    const isActive = !isBenchpool && !isDisabled && (pathname === item.href || pathname.startsWith(item.href + '/'));
    const isBrand = 'isBrand' in item && item.isBrand;

    const linkClass = cn(
        'group flex h-9 items-center rounded-[var(--radius-sm)] transition-all duration-150 border-l-[3px]',
        isOpen ? 'w-full justify-between gap-3 px-2.5 text-[13px] font-medium' : 'w-10 justify-center border-l-0',
        isDisabled
            ? 'border-transparent text-[var(--text-subtle)] opacity-50 cursor-not-allowed select-none'
            : cn(
                  'active:scale-[0.985]',
                  isActive
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)] font-semibold shadow-2xs'
                      : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--surface)] hover:text-[var(--text-strong)]',
              ),
        isBenchpool && benchpoolLoading && 'opacity-60 cursor-wait',
    );

    const content = (
        <>
            <div className={cn('flex items-center', isOpen ? 'min-w-0 gap-3' : 'justify-center')}>
                {isBrand ? (
                    <item.icon
                        className={cn('h-4 w-4 shrink-0', isActive && 'ring-1 ring-[var(--accent)]/40 rounded-xs')}
                    />
                ) : (
                    <item.icon
                        className={cn(
                            'h-4 w-4 shrink-0',
                            !isDisabled && 'transition-transform duration-150 group-hover:scale-105',
                            isDisabled
                                ? 'text-[var(--text-subtle)]'
                                : isActive
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--accent)]/70 group-hover:text-[var(--accent)]',
                        )}
                        strokeWidth={1.75}
                        aria-hidden="true"
                    />
                )}
                {isOpen && (
                    <span
                        className={cn(
                            'truncate transition-colors',
                            isDisabled
                                ? 'text-[var(--text-subtle)]'
                                : isActive
                                  ? 'text-[var(--text-strong)] font-semibold'
                                  : 'group-hover:text-[var(--text-strong)]',
                        )}
                    >
                        {isBenchpool && benchpoolLoading ? 'Opening Recruiter Pro…' : item.name}
                    </span>
                )}
            </div>
            {isOpen && badgeCount ? (
                <span
                    className={cn(
                        'flex h-5 min-w-[20px] items-center justify-center rounded-[var(--radius-sm)] px-1.5 text-[10px] font-semibold transition-colors',
                        isActive
                            ? 'bg-[var(--surface-raised)] text-[var(--text-strong)]'
                            : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]',
                    )}
                >
                    {badgeCount}
                </span>
            ) : null}
        </>
    );

    if (isDisabled) {
        return (
            <li key={item.name}>
                <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    title={!isOpen ? `${item.name} (Disabled)` : undefined}
                    className={linkClass}
                >
                    {content}
                </button>
            </li>
        );
    }

    if (isBenchpool) {
        return (
            <li key={item.name}>
                <button
                    type="button"
                    disabled={benchpoolLoading}
                    onClick={onBenchpoolClick}
                    title={!isOpen ? item.name : undefined}
                    className={linkClass}
                >
                    {content}
                </button>
            </li>
        );
    }

    return (
        <li key={item.name}>
            <Link
                href={item.href}
                title={!isOpen ? (badgeCount ? `${item.name} (${badgeCount})` : item.name) : undefined}
                className={linkClass}
            >
                {content}
            </Link>
        </li>
    );
}

type SidebarProps = {
    isOpen?: boolean;
    onToggle?: () => void;
};

export function Sidebar({ isOpen = true, onToggle }: SidebarProps) {
    const pathname = usePathname();
    const [benchpoolLoading, setBenchpoolLoading] = useState(false);
    const { name, role, initials, profile_picture } = useProfile();
    const { data: whatsAppEnabled } = useWhatsAppEnabled();
    const { unreadCount } = useWhatsAppUnreadCount();

    const handleBenchpoolLaunch = async () => {
        if (benchpoolLoading) return;
        setBenchpoolLoading(true);
        try {
            const { code, redirect_url } = await authService.createSsoHandoff();
            const configuredBase = (process.env.NEXT_PUBLIC_BDM_URL || '').trim().replace(/\/+$/, '');
            const targetUrl = configuredBase
                ? `${configuredBase}/sso?code=${encodeURIComponent(code)}`
                : redirect_url;
            window.location.assign(targetUrl);
        } catch (err) {
            setBenchpoolLoading(false);
            toast.error(getApiError(err) || 'You are not authorized to access Recruiter Pro.');
        }
    };

    const connectItems: SidebarItem[] = whatsAppEnabled
        ? [
              connectNavigation[0],
        { name: 'WA Templates', href: '/whatsapp-templates', icon: WhatsAppBrandIcon, isBrand: true as const },
        connectNavigation[1],
          ]
        : [...connectNavigation];

    const groups: { section: string; items: readonly SidebarItem[] }[] = [
        { section: 'Workspace', items: workspaceNavigation },
        { section: 'Operations', items: operationsNavigation },
        { section: 'Connect', items: connectItems },
        { section: 'Administration', items: adminNavigation },
    ];

    return (
        <aside
            className={cn(
                'fixed inset-y-0 left-0 z-40 flex h-screen shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface-muted)] transition-[width,transform] duration-300 ease-out',
                isOpen ? 'w-[var(--sidebar-w)] translate-x-0' : 'w-14 -translate-x-full md:translate-x-0',
            )}
        >
            <div
                className={cn(
                    'flex h-[var(--topbar-h)] shrink-0 items-center border-b border-[var(--border-subtle)] px-4',
                    isOpen ? 'justify-between' : 'justify-center px-0',
                )}
            >
                {isOpen && <AppLogo variant="sidebar" />}
                {onToggle && (
                    <button
                        type="button"
                        onClick={onToggle}
                        aria-label={isOpen ? 'Hide sidebar' : 'Show sidebar'}
                        title={isOpen ? 'Hide sidebar' : 'Show sidebar'}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)]"
                    >
                        {isOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
                    </button>
                )}
            </div>

            <nav
                className={cn('flex-1 overflow-y-auto py-4', isOpen ? 'px-3' : 'flex flex-col items-center px-2')}
                aria-label="Main"
            >
                {groups.map((group) => (
                    <div key={group.section} className={cn('mb-5', !isOpen && 'w-full')}>
                        {isOpen && (
                            <div className="mb-1.5 px-2 text-[11px] font-medium text-[var(--text-subtle)]">
                                {group.section}
                            </div>
                        )}
                        <ul className={cn('space-y-1', !isOpen && 'flex flex-col items-center')}>
                            {group.items.map((item) => (
                                <SidebarNavLink
                                    key={item.name}
                                    item={item}
                                    pathname={pathname}
                                    isOpen={isOpen}
                                    badgeCount={whatsAppEnabled && item.name === 'WhatsApp' ? unreadCount : undefined}
                                    onBenchpoolClick={'launchesNewApp' in item ? handleBenchpoolLaunch : undefined}
                                    benchpoolLoading={'launchesNewApp' in item ? benchpoolLoading : false}
                                />
                            ))}
                        </ul>
                    </div>
                ))}
            </nav>

    <div className={cn('border-t border-[var(--border-subtle)] p-3', !isOpen && 'flex justify-center p-2')}>
        <Link
            href="/settings"
            className={cn(
                'flex items-center rounded-[var(--radius-md)] transition-colors hover:bg-[var(--surface-muted)]',
                isOpen ? 'w-full gap-3 p-2' : 'justify-center p-1',
            )}
            title={name || 'Profile'}
        >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--surface-raised)] text-xs font-semibold text-[var(--text-strong)] ring-1 ring-inset ring-[var(--border)] overflow-hidden">
                        {profile_picture ? (
                            <img src={profile_picture} alt={name || 'User'} className="h-full w-full object-cover" />
                        ) : (
                            initials || 'U'
                        )}
                    </div>
                    {isOpen && (
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-medium text-[var(--text-strong)]" suppressHydrationWarning>
                                {name || 'Workspace User'}
                            </div>
                            <div className="truncate text-[11px] text-[var(--text-subtle)]" suppressHydrationWarning>
                                {role || 'Member'}
                            </div>
                        </div>
                    )}
                </Link>
            </div>
        </aside>
        );
}
