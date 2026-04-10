'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useProfile } from '@/hooks/useProfile';
import {
    Users,
    Briefcase,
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
import { cn } from '@/lib/utils';

const navigation = [
    { name: 'Candidates', href: '/candidates', icon: Users },
    { name: 'Jobs', href: '/jobs', icon: Briefcase },
    { name: 'Interviews', href: '/interviews', icon: Calendar },
    { name: 'Leads', href: '/leads', icon: Target },
    { name: 'Freelancers', href: '/freelancers', icon: UserCircle2 },
    { name: 'Benchpool', href: '/benchpool', icon: UsersRound },
    { name: 'Calendar', href: '/calendar', icon: CalendarDays },
    { name: 'Integration', href: '/integration', icon: Plug },
    { name: 'Reports', href: '/reports', icon: BarChart2 },
    { name: 'Settings', href: '/settings', icon: Settings },
];

export function Sidebar() {
    const pathname = usePathname();
    const [isOpen, setIsOpen] = useState(false);
    const { name, role, initials, profile_picture } = useProfile();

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
                {/* Logo */}
                <div className="flex h-16 shrink-0 items-center px-5 border-b border-purple-800/50">
                    <div className="flex items-center gap-2.5">
                        <div className="bg-purple-400/20 p-1.5 rounded-lg">
                            <svg className="h-5 w-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
                            </svg>
                        </div>
                        <div>
                            <div className="text-base font-bold text-white leading-tight">Recruit.Pro</div>
                            <div className="text-[10px] text-purple-200 font-medium leading-tight">AI Powered Recruitment</div>
                        </div>
                    </div>
                </div>

                {/* Navigation */}
                <nav className="flex-1 px-3 py-4 overflow-y-auto">
                    <ul className="space-y-0.5">
                        {navigation.map((item) => {
                            const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
                            return (
                                <li key={item.name}>
                                    <Link
                                        href={item.href}
                                        className={cn(
                                            isActive
                                                ? 'bg-purple-500/30 text-white font-semibold'
                                                : 'text-purple-200 hover:text-white hover:bg-purple-500/20 font-medium',
                                            'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all duration-150'
                                        )}
                                    >
                                        <item.icon
                                            className={cn(
                                                isActive ? 'text-white' : 'text-purple-300 group-hover:text-white',
                                                'h-4.5 w-4.5 shrink-0 transition-colors'
                                            )}
                                            style={{ width: '18px', height: '18px' }}
                                            aria-hidden="true"
                                        />
                                        {item.name}
                                    </Link>
                                </li>
                            );
                        })}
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
