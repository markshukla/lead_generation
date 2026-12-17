'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
    Bell,
    Search,
    Mail,
    LogOut,
    Settings as SettingsIcon,
    User,
    MessageSquare,
    PanelLeftOpen,
} from 'lucide-react';
import { useProfile } from '@/hooks/useProfile';
import { authService } from '@/modules/auth/services/authService';

function getGreeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
}

type NavbarProps = {
    onToggleSidebar?: () => void;
};

export function Navbar({ onToggleSidebar }: NavbarProps) {
    const { name, email, initials, profile_picture } = useProfile();
    const router = useRouter();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [greeting, setGreeting] = useState('Welcome');
    const dropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setGreeting(getGreeting());
        const interval = setInterval(() => setGreeting(getGreeting()), 60000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleLogout = async () => {
        setIsDropdownOpen(false);
        await authService.logout();
        router.push('/login');
    };

    return (
        <header className="sticky top-0 z-40 h-[var(--topbar-h)] shrink-0 border-b border-[var(--border)] bg-[var(--surface)]">
            <div className="flex h-full items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5">
                <div className="min-w-0 flex items-center gap-3">
                    {onToggleSidebar && (
                        <button
                            type="button"
                            onClick={onToggleSidebar}
                            className="flex md:hidden h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                            aria-label="Toggle navigation menu"
                        >
                            <PanelLeftOpen className="h-4 w-4" />
                        </button>
                    )}
                    <h1 className="truncate text-base font-semibold text-[var(--text-strong)]" suppressHydrationWarning>
                        <span>{greeting}</span>
                        {name ? `, ${name}` : ''}
                    </h1>
                </div>

                {/* Global Search */}
                <div className="relative hidden lg:flex flex-1 max-w-sm mx-4">
                    <Search
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-subtle)]"
                        aria-hidden="true"
                    />
                    <input
                        id="global-search"
                        className="ui-focus block h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-muted)] py-0 pl-9 pr-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)]"
                        placeholder="Search candidates, jobs, clients..."
                        type="search"
                        name="search"
                    />
                </div>

                {/* Right Quick Actions & User Menu */}
                <div className="flex shrink-0 items-center gap-2">
                    <Link
                        href="/whatsapp"
                        title="WhatsApp"
                        aria-label="WhatsApp"
                        className="hidden md:flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent)] text-white shadow-xs transition-all hover:opacity-95 hover:scale-105"
                    >
                        <MessageSquare className="h-[18px] w-[18px]" />
                    </Link>

                    <Link
                        href="/outlook"
                        title="Outlook Mail"
                        aria-label="Outlook Mail"
                        className="hidden lg:flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-[#EA4335] text-white shadow-xs transition-all hover:opacity-95 hover:scale-105"
                    >
                        <Mail className="h-[18px] w-[18px]" />
                    </Link>

                    <button
                        type="button"
                        title="Notifications"
                        aria-label="Notifications"
                        className="relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-[#fdc06a] text-white shadow-xs transition-all hover:opacity-95 hover:scale-105"
                    >
                        <Bell className="h-[18px] w-[18px]" />
                    </button>

                    <Link
                        href="/settings"
                        title="Theme & Workspace Settings"
                        aria-label="Theme & Workspace Settings"
                        className="hidden lg:flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-[#5856D6] text-white shadow-xs transition-all hover:opacity-95 hover:scale-105"
                    >
                        <SettingsIcon className="h-[18px] w-[18px]" />
                    </Link>

                    <div className="mx-1 hidden sm:block h-6 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

                    {/* User Avatar Dropdown */}
                    <div className="relative" ref={dropdownRef}>
                        <button
                            type="button"
                            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                            className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-1.5 py-1 hover:bg-[var(--surface-muted)] transition-colors select-none"
                        >
                            <div className="hidden sm:block text-right">
                                <p className="text-[13px] font-semibold text-[var(--text-strong)] leading-tight truncate max-w-[150px]">
                                    {name}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)] leading-tight truncate max-w-[150px]">
                                    {email}
                                </p>
                            </div>
                            <div className="h-8 w-8 rounded-[var(--radius-sm)] bg-[var(--accent)] flex items-center justify-center text-white font-semibold text-xs shrink-0 overflow-hidden shadow-xs ring-1 ring-inset ring-[var(--border)]">
                                {profile_picture ? (
                                    <img src={profile_picture} alt={name || 'User'} className="h-full w-full object-cover" />
                                ) : (
                                    initials || 'U'
                                )}
                            </div>
                        </button>

                        {isDropdownOpen && (
                            <div className="absolute right-0 mt-2 w-56 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] z-50 overflow-hidden">
                                <div className="sm:hidden px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--surface-muted)]">
                                    <p className="text-sm font-medium text-[var(--text-strong)] truncate">{name}</p>
                                    <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">{email}</p>
                                </div>

                                <div className="p-1.5 space-y-0.5">
                                    <Link
                                        href="/settings"
                                        onClick={() => setIsDropdownOpen(false)}
                                        className="w-full text-left px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--surface-muted)] hover:text-[var(--accent-strong)] rounded-[var(--radius-sm)] flex items-center transition-colors"
                                    >
                                        <User className="w-4 h-4 mr-2.5 text-[var(--text-muted)]" />
                                        Profile & Preferences
                                    </Link>
                                    <Link
                                        href="/settings"
                                        onClick={() => setIsDropdownOpen(false)}
                                        className="w-full text-left px-3 py-2 text-sm text-[var(--text)] hover:bg-[var(--surface-muted)] hover:text-[var(--accent-strong)] rounded-[var(--radius-sm)] flex items-center transition-colors border-b border-[var(--border-subtle)] mb-1 pb-2.5"
                                    >
                                        <SettingsIcon className="w-4 h-4 mr-2.5 text-[var(--text-muted)]" />
                                        Theme & Settings
                                    </Link>

                                    <button
                                        type="button"
                                        onClick={handleLogout}
                                        className="w-full text-left px-3 py-2 text-sm text-[var(--danger)] hover:bg-[var(--danger-soft)] rounded-[var(--radius-sm)] flex items-center transition-colors font-medium"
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
