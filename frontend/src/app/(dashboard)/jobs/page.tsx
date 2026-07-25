'use client';

import { Suspense } from 'react';
import { JobsListPage } from '@/modules/jobs/components/JobsListPage';
import { JOBS_PAGE_CONFIG } from '@/modules/jobs/jobsListPageConfig';

export default function JobsPage() {
    return (
        <Suspense
            fallback={
                <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
                    Loading jobs…
                </div>
            }
        >
            <JobsListPage config={JOBS_PAGE_CONFIG} />
        </Suspense>
    );
}
