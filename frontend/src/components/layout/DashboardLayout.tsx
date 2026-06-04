import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { CompanyInitializer } from './CompanyInitializer';
import { DashboardAuthGuard } from './DashboardAuthGuard';

interface DashboardLayoutProps {
    children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
    return (
        <div className="flex h-screen overflow-hidden bg-[#F9FAFB]">
            <CompanyInitializer />
            <Sidebar />
            <div className="flex flex-col flex-1 w-full overflow-hidden">
                <Navbar />
                {/* min-h-0: allows this flex child to shrink to the viewport so height:100% children align with the visible main area */}
                <main className="min-h-0 flex-1 overflow-y-auto w-full p-4 sm:p-6 lg:p-8">
                    <DashboardAuthGuard>{children}</DashboardAuthGuard>
                </main>
            </div>
        </div>
    );
}
