'use client';

import { Suspense } from 'react';
import { JobsListPage } from '@/modules/jobs/components/JobsListPage';
import { JOB_BENCHPOOL_PAGE_CONFIG } from '@/modules/jobs/jobsListPageConfig';

export default function JobBenchpoolPage() {
    return (
        <Suspense fallback={<div className="p-8 text-gray-500">Loading...</div>}>
            <JobsListPage config={JOB_BENCHPOOL_PAGE_CONFIG} />
        </Suspense>
    );
}
