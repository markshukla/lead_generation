'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { MobileBottomNav } from './MobileBottomNav';
import { CompanyInitializer } from './CompanyInitializer';
import { DashboardAuthGuard } from './DashboardAuthGuard';

interface DashboardLayoutProps {
    children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
    const [sidebarOpen, setSidebarOpen] = useState(true);

    useEffect(() => {
        const syncSidebar = () => setSidebarOpen(window.innerWidth >= 1280);
        syncSidebar();
        window.addEventListener('resize', syncSidebar);
        return () => window.removeEventListener('resize', syncSidebar);
    }, []);

    return (
        <div className="flex h-screen max-h-screen overflow-hidden bg-[var(--page)] text-[var(--text)]">
            <CompanyInitializer />

            {sidebarOpen && (
                <div
                    className="fixed inset-0 z-[35] bg-black/40 backdrop-blur-xs md:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            <div
                className={cn(
                    'relative shrink-0 transition-[width] duration-300 ease-out h-full overflow-hidden',
                    sidebarOpen ? 'w-[var(--sidebar-w)]' : 'w-0 md:w-14',
                )}
            >
                <Sidebar isOpen={sidebarOpen} onToggle={() => setSidebarOpen((prev) => !prev)} />
            </div>

            <div className="min-w-0 flex-1 flex flex-col h-full overflow-hidden">
                <Navbar onToggleSidebar={() => setSidebarOpen((prev) => !prev)} />
                <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden w-full p-3 sm:p-4 lg:p-5 pb-6 sm:pb-8">
                    <DashboardAuthGuard>
                        <div className="motion-page">{children}</div>
                    </DashboardAuthGuard>
                </main>
                <MobileBottomNav />
            </div>
        </div>
    );
}
