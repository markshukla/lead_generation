'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Search, Mail, LogOut, Settings as SettingsIcon, User } from 'lucide-react';
import { useProfile } from '@/hooks/useProfile';
import { authService } from '@/modules/auth/services/authService';

export function Navbar() {
    const { name, email, initials, profile_picture } = useProfile();
    const router = useRouter();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown when clicking outside
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    const handleLogout = async () => {
        setIsDropdownOpen(false);
        await authService.logout();
        console.info('[AUTH REDIRECT]', {
            file: 'frontend/src/components/layout/Navbar.tsx',
            function: 'handleLogout',
            reason: 'explicit user logout completed',
            target: '/login',
            token: Boolean(localStorage.getItem('token')),
            refresh: Boolean(localStorage.getItem('refresh_token')),
        });
        router.push('/login');
    };

    return (
        <div className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-x-4 border-b border-gray-100 bg-white px-6 shadow-none">
            {/* Global Search */}
            <div className="relative flex flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden="true" />
                <input
                    id="global-search"
                    className="block h-9 w-full rounded-lg border border-gray-200 bg-gray-50 py-0 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                    placeholder="Search candidates, jobs, etc..."
                    type="search"
                    name="search"
                />
            </div>

            <div className="flex items-center gap-x-3 ml-auto">
                {/* Messages icon */}
                <button type="button" className="relative p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-50 transition-colors">
                    <span className="sr-only">View messages</span>
                    <Mail className="h-5 w-5" aria-hidden="true" />
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-purple-500 text-[10px] font-bold text-white ring-2 ring-white">
                        2
                    </span>
                </button>

                {/* Notifications icon */}
                <button type="button" className="relative p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-50 transition-colors">
                    <span className="sr-only">View notifications</span>
                    <Bell className="h-5 w-5" aria-hidden="true" />
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-purple-500 text-[10px] font-bold text-white ring-2 ring-white">
                        2
                    </span>
                </button>

                {/* Separator */}
                <div className="h-6 w-px bg-gray-200" aria-hidden="true" />

                {/* User avatar + name */}
                <div className="relative" ref={dropdownRef}>
                    <div 
                        className="flex items-center gap-3 cursor-pointer select-none group ml-2"
                        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    >
                        <div className="hidden sm:block text-right">
                            <p className="text-sm font-semibold text-gray-900 leading-tight truncate max-w-[180px]">{name}</p>
                            <p className="text-xs text-gray-500 leading-tight truncate max-w-[180px]">{email}</p>
                        </div>
                        <div className="h-9 w-9 rounded-full bg-[#6D28D9] flex items-center justify-center text-white font-bold text-sm shrink-0 overflow-hidden shadow-sm border border-purple-200 ring-2 ring-transparent group-hover:ring-purple-100 transition-all">
                            {profile_picture ? (
                                <img src={profile_picture} alt={name || "User"} className="h-full w-full object-cover" />
                            ) : (
                                initials || 'U'
                            )}
                        </div>
                    </div>

                    {/* Dropdown Menu */}
                    {isDropdownOpen && (
                        <div className="absolute right-0 mt-2 w-56 transform opacity-100 scale-100 bg-white rounded-xl shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none transition-all duration-200 z-50 overflow-hidden border border-gray-100">
                            {/* Mobile Info View */}
                            <div className="sm:hidden px-4 py-3 border-b border-gray-100 bg-gray-50/50">
                                <p className="text-sm font-medium text-gray-900 truncate">{name}</p>
                                <p className="text-xs text-gray-500 truncate mt-0.5">{email}</p>
                            </div>
                            
                            <div className="p-1.5">
                                <button className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 hover:text-purple-700 rounded-lg flex items-center transition-colors">
                                    <User className="w-4 h-4 mr-2.5 text-gray-400 group-hover:text-purple-600" />
                                    Your Profile
                                </button>
                                <button className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 hover:text-purple-700 rounded-lg flex items-center transition-colors border-b border-gray-100 mb-1">
                                    <SettingsIcon className="w-4 h-4 mr-2.5 text-gray-400 group-hover:text-purple-600" />
                                    Account Settings
                                </button>
                                
                                <button 
                                    onClick={handleLogout}
                                    className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50 hover:text-red-700 rounded-lg flex items-center transition-colors font-medium"
                                >
                                    <LogOut className="w-4 h-4 mr-2.5 text-red-500" />
                                    Log out
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

