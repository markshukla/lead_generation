'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    Bell,
    Search,
    Mail,
    LogOut,
    Settings as SettingsIcon,
    User,
    MessageSquare,
    PanelLeftOpen,
    ChevronRight,
} from 'lucide-react';
import { useProfile } from '@/hooks/useProfile';
import { authService } from '@/modules/auth/services/authService';
import { BRAND } from '@/brand/brand.config';

const ROUTE_TITLES: { prefix: string; group: string; title: string }[] = [
    { prefix: '/dashboard', group: 'Workspace', title: 'Overview' },
    { prefix: '/candidates', group: 'Workspace', title: 'Candidates' },
    { prefix: '/jobs', group: 'Workspace', title: 'Jobs' },
    { prefix: '/clients', group: 'Workspace', title: 'Clients' },
    { prefix: '/leads', group: 'Workspace', title: 'Clients' },
    { prefix: '/job-benchpool', group: 'Workspace', title: 'Job Benchpool' },
    { prefix: '/benchpool', group: 'Workspace', title: 'Bench Pool' },
    { prefix: '/interviews', group: 'Operations', title: 'Interviews' },
    { prefix: '/calendar', group: 'Operations', title: 'Calendar' },
    { prefix: '/freelancers', group: 'Operations', title: 'Freelancers' },
    { prefix: '/integration', group: 'Operations', title: 'Integrations' },
    { prefix: '/whatsapp-templates', group: 'Connect', title: 'WA Templates' },
    { prefix: '/whatsapp', group: 'Connect', title: 'WhatsApp' },
    { prefix: '/outlook', group: 'Connect', title: 'Outlook' },
    { prefix: '/bulk-email', group: 'Connect', title: 'Bulk Email' },
    { prefix: '/reports', group: 'Administration', title: 'Reports' },
    { prefix: '/settings', group: 'Administration', title: 'Settings' },
];

type NavbarProps = {
    onToggleSidebar?: () => void;
};

export function Navbar({ onToggleSidebar }: NavbarProps) {
    const { name, email, initials, profile_picture } = useProfile();
    const pathname = usePathname();
    const router = useRouter();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);

    const activeRoute =
        ROUTE_TITLES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)) ?? {
            group: 'Workspace',
            title: BRAND.appName,
        };

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        }
        function handleShortcut(event: KeyboardEvent) {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                searchInputRef.current?.focus();
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleShortcut);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleShortcut);
        };
    }, []);

    const handleLogout = async () => {
        setIsDropdownOpen(false);
        await authService.logout();
        router.push('/login');
    };

    return (
        <header className="sticky top-0 z-30 h-[var(--topbar-h)] shrink-0 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md">
            <div className="flex h-full items-center justify-between gap-3 px-4 sm:px-6">
                <div className="min-w-0 flex items-center gap-2.5">
                    {onToggleSidebar && (
                        <button
                            type="button"
                            onClick={onToggleSidebar}
                            className="flex md:hidden h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text-strong)] active:scale-95 transition"
                            aria-label="Toggle navigation menu"
                        >
                            <PanelLeftOpen className="h-4 w-4" />
                        </button>
                    )}

                    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
                        <span className="hidden sm:inline text-xs font-medium text-[var(--text-subtle)]">
                            {activeRoute.group}
                        </span>
                        <ChevronRight className="hidden sm:inline h-3.5 w-3.5 text-[var(--text-subtle)] shrink-0" />
                        <span className="truncate font-semibold tracking-[-0.01em] text-[var(--text-strong)]">
                            {activeRoute.title}
                        </span>
                    </nav>
                </div>

                {/* Global Search */}
                <div className="relative hidden lg:flex flex-1 max-w-md mx-4">
                    <Search
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-subtle)]"
                        aria-hidden="true"
                    />
                    <input
                        ref={searchInputRef}
                        id="global-search"
                        className="ui-focus block h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-muted)]/70 py-0 pl-9 pr-14 text-[13px] text-[var(--text)] placeholder:text-[var(--text-subtle)] transition-colors hover:bg-[var(--surface)] focus:bg-[var(--surface)]"
                        placeholder="Search candidates, jobs, clients..."
                        type="search"
                        name="search"
                    />
                    <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden xl:inline-flex items-center rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-subtle)]">
                        Ctrl K
                    </kbd>
                </div>

                {/* Right Quick Actions & User Menu */}
                <div className="flex shrink-0 items-center gap-1.5">
                    <Link
                        href="/whatsapp"
                        title="WhatsApp"
                        aria-label="WhatsApp"
                        className="hidden md:flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-muted)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)] active:scale-95"
                    >
                        <MessageSquare className="h-4 w-4" />
                    </Link>

                    <Link
                        href="/outlook"
                        title="Outlook Mail"
                        aria-label="Outlook Mail"
                        className="hidden lg:flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-muted)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)] active:scale-95"
                    >
                        <Mail className="h-4 w-4" />
                    </Link>

                    <button
                        type="button"
                        title="Notifications"
                        aria-label="Notifications"
                        className="relative flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-muted)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)] active:scale-95"
                    >
                        <Bell className="h-4 w-4" />
                        <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                    </button>

                    <Link
                        href="/settings"
                        title="Settings"
                        aria-label="Settings"
                        className="hidden lg:flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-muted)] transition-all duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)] active:scale-95"
                    >
                        <SettingsIcon className="h-4 w-4" />
                    </Link>

                    <div className="mx-1.5 hidden sm:block h-5 w-px bg-[var(--border)]" aria-hidden="true" />

                    {/* User Avatar Dropdown */}
                    <div className="relative" ref={dropdownRef}>
                        <button
                            type="button"
                            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                            className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-1.5 py-1 hover:bg-[var(--surface-muted)] active:scale-[0.98] transition-all select-none"
                        >
                            <div className="hidden sm:block text-right">
                                <p className="text-[12.5px] font-semibold text-[var(--text-strong)] leading-tight truncate max-w-[140px]">
                                    {name}
                                </p>
                                <p className="text-[11px] text-[var(--text-subtle)] leading-tight truncate max-w-[140px]">
                                    {email}
                                </p>
                            </div>
                            <div className="h-8 w-8 rounded-[var(--radius-sm)] bg-[var(--accent)] flex items-center justify-center text-white font-semibold text-xs shrink-0 overflow-hidden ring-1 ring-inset ring-black/10">
                                {profile_picture ? (
                                    <img src={profile_picture} alt={name || 'User'} className="h-full w-full object-cover" />
                                ) : (
                                    initials || 'U'
                                )}
                            </div>
                        </button>

                        {isDropdownOpen && (
                            <div className="motion-popover absolute right-0 mt-2 w-56 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] z-50 overflow-hidden">
                                <div className="sm:hidden px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-muted)]">
                                    <p className="text-sm font-medium text-[var(--text-strong)] truncate">{name}</p>
                                    <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">{email}</p>
                                </div>

                                <div className="p-1.5 space-y-0.5">
                                    <Link
                                        href="/settings"
                                        onClick={() => setIsDropdownOpen(false)}
                                        className="w-full text-left px-3 py-2 text-[13px] text-[var(--text)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)] rounded-[var(--radius-sm)] flex items-center transition-colors"
                                    >
                                        <User className="w-4 h-4 mr-2.5 text-[var(--text-muted)]" />
                                        Profile &amp; Preferences
                                    </Link>
                                    <Link
                                        href="/settings"
                                        onClick={() => setIsDropdownOpen(false)}
                                        className="w-full text-left px-3 py-2 text-[13px] text-[var(--text)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)] rounded-[var(--radius-sm)] flex items-center transition-colors border-b border-[var(--border-subtle)] mb-1 pb-2.5"
                                    >
                                        <SettingsIcon className="w-4 h-4 mr-2.5 text-[var(--text-muted)]" />
                                        Appearance &amp; Settings
                                    </Link>

                                    <button
                                        type="button"
                                        onClick={handleLogout}
                                        className="w-full text-left px-3 py-2 text-[13px] text-[var(--danger)] hover:bg-[var(--danger-soft)] rounded-[var(--radius-sm)] flex items-center transition-colors font-medium"
                                    >
                                        <LogOut className="w-4 h-4 mr-2.5" />
                                        Log out
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
}
