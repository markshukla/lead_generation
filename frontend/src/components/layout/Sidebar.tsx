'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useProfile } from '@/hooks/useProfile';
import {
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
    Menu,
    X,
    Plug,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { AppLogo, OutlookBrandIcon, WhatsAppBrandIcon } from '@/brand';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import { useWhatsAppUnreadCount } from '@/hooks/useWhatsAppUnreadCount';
import { authService } from '@/modules/auth/services/authService';
import { getApiError } from '@/lib/apiUtils';

const mainNavigation = [
    { name: 'Candidates', href: '/candidates', icon: Users },
    { name: 'Jobs', href: '/jobs', icon: Briefcase },
    { name: 'Clients', href: '/leads', icon: Target },
    // Opens BDMRecruitScrapper through the SSO handoff (a button, not a link).
    { name: 'Recruit Pro', href: '/benchpool', icon: UsersRound, launchesNewApp: true },
    { name: 'Job Benchpool', href: '/job-benchpool', icon: BriefcaseBusiness },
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

const bottomNavigation = [
    { name: 'Reports', href: '/reports', icon: BarChart2 },
    { name: 'Settings', href: '/settings', icon: Settings },
] as const;

type MainNavItem = (typeof mainNavigation)[number];
type ConnectNavItem = (typeof connectNavigation)[number];
type BottomNavItem = (typeof bottomNavigation)[number];
type BrandConnectNavItem = {
    name: string;
    href: string;
    icon: typeof WhatsAppBrandIcon | typeof OutlookBrandIcon;
    isBrand: true;
};
type SidebarItem = MainNavItem | ConnectNavItem | BottomNavItem | BrandConnectNavItem;

function SidebarNavLink({
    item,
    pathname,
    badgeCount,
    onBenchpoolClick,
    benchpoolLoading,
}: {
    item: SidebarItem;
    pathname: string;
    badgeCount?: number;
    onBenchpoolClick?: () => void;
    benchpoolLoading?: boolean;
}) {
    const isBenchpool = 'launchesNewApp' in item && item.launchesNewApp;
    const isActive = !isBenchpool && (pathname === item.href || pathname.startsWith(item.href + '/'));
    const isBrand = 'isBrand' in item && item.isBrand;
    const linkClass = cn(
        isActive
            ? 'bg-purple-500/30 text-white font-semibold'
            : 'text-purple-200 hover:text-white hover:bg-purple-500/20 font-medium',
        'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all duration-150',
        isBenchpool && benchpoolLoading && 'opacity-60 cursor-wait',
    );
    const content = (
        <>
            {isBrand ? (
                <item.icon
                    className={cn('h-[18px] w-[18px] shrink-0', isActive && 'ring-1 ring-white/35 rounded-sm')}
                />
            ) : (
                <item.icon
                    className={cn(
                        isActive ? 'text-white' : 'text-purple-300 group-hover:text-white',
                        'h-4.5 w-4.5 shrink-0 transition-colors'
                    )}
                    style={{ width: '18px', height: '18px' }}
                    strokeWidth={1.5}
                    aria-hidden="true"
                />
            )}
            {isBenchpool && benchpoolLoading ? 'Opening Recruit Pro…' : item.name}
            {badgeCount ? (
                <span className="ml-auto bg-[#1b9e59] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[20px] text-center shrink-0">
                    {badgeCount}
                </span>
            ) : null}
        </>
    );

    if (isBenchpool) {
        return (
            <li key={item.name}>
                <button
                    type="button"
                    disabled={benchpoolLoading}
                    onClick={onBenchpoolClick}
                    className={linkClass}
                >
                    {content}
                </button>
            </li>
        );
    }

    return (
        <li key={item.name}>
            <Link href={item.href} className={linkClass}>
                {content}
            </Link>
        </li>
    );
}

export function Sidebar() {
    const pathname = usePathname();
    const [isOpen, setIsOpen] = useState(false);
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
            toast.error(getApiError(err, 'You are not authorized to access Recruit Pro.'));
        }
    };

    const connectItems: SidebarItem[] = whatsAppEnabled
        ? [
              connectNavigation[0],
              { name: 'WA Templates', href: '/whatsapp-templates', icon: WhatsAppBrandIcon, isBrand: true as const },
              connectNavigation[1],
          ]
        : [...connectNavigation];

    return (
        <>
            {/* Mobile menu button */}
            <button
                type="button"
                className="lg:hidden fixed top-4 right-4 z-50 p-2 rounded-md bg-[#4C1D95] text-white hover:bg-purple-800"
                onClick={() => setIsOpen(!isOpen)}
            >
                <span className="sr-only">Open sidebar</span>
                {isOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
            </button>

            <div className={cn(
                "fixed inset-y-0 left-0 z-40 w-60 transform flex flex-col bg-[#4C1D95] border-r border-purple-800/50 shadow-lg transition-transform duration-300 ease-in-out lg:static lg:translate-x-0",
                isOpen ? "translate-x-0" : "-translate-x-full"
            )}>
                <AppLogo variant="sidebar" />

                {/* Navigation */}
                <nav className="flex-1 px-3 py-4 overflow-y-auto" aria-label="Main">
                    <ul className="space-y-0.5">
                        {mainNavigation.map((item) => (
                            <SidebarNavLink
                                key={item.name}
                                item={item}
                                pathname={pathname}
                                onBenchpoolClick={'launchesNewApp' in item ? handleBenchpoolLaunch : undefined}
                                benchpoolLoading={'launchesNewApp' in item ? benchpoolLoading : false}
                            />
                        ))}

                        <li className="list-none pt-2 mt-1 border-t border-purple-800/50" aria-hidden="true">
                            <span className="block px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-purple-300/90">
                                Connect
                            </span>
                        </li>

                        {connectItems.map((item) => (
                            <SidebarNavLink
                                key={item.name}
                                item={item}
                                pathname={pathname}
                                badgeCount={whatsAppEnabled && item.name === 'WhatsApp' ? unreadCount : undefined}
                            />
                        ))}

                        {bottomNavigation.map((item) => (
                            <SidebarNavLink key={item.name} item={item} pathname={pathname} />
                        ))}
                    </ul>
                </nav>

                {/* User Profile at bottom */}
                <div className="border-t border-purple-800/50 px-4 py-3 flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-purple-500/40 flex items-center justify-center text-white font-bold text-sm shrink-0 overflow-hidden">
                        {profile_picture ? (
                            <img src={profile_picture} alt={name || "User"} className="h-full w-full object-cover" />
                        ) : (
                            initials || 'U'
                        )}
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate tracking-tight">{name}</p>
                        <p className="text-[11px] font-medium text-purple-200 uppercase tracking-wider truncate mt-0.5">{role}</p>
                    </div>
                </div>
            </div>
        </>
    );
}
