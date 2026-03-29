import { Suspense } from 'react';
import { DashboardContent } from '@/modules/dashboard/components/DashboardContent';

export default function Dashboard() {
    return (
        <Suspense fallback={<div className="text-sm text-gray-500">Loading dashboard...</div>}>
            <DashboardContent />
        </Suspense>
    );
}
