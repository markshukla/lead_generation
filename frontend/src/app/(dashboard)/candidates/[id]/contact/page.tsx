'use client';

import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { ContactCandidatePanel } from '@/modules/candidates/components/ContactCandidatePanel';
import { candidateService, type Candidate } from '@/modules/candidates/services/candidateService';
import { getApiError } from '@/lib/apiUtils';
import { DetailPageBackRow } from '@/components/navigation/DetailPageBackRow';
import { useNavigateBack } from '@/hooks/useNavigateBack';

function CandidateContactPageInner() {
    const params = useParams();
    const router = useRouter();
    const { navigateBack } = useNavigateBack();
    const id = params?.id as string | undefined;
    const [candidate, setCandidate] = useState<Candidate | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!id) {
            setError('Missing candidate');
            setLoading(false);
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const data = await candidateService.getCandidate(id);
                if (!cancelled) {
                    setCandidate(data);
                    setError(null);
                }
            } catch (e) {
                if (!cancelled) {
                    setError(getApiError(e) || 'Could not load candidate');
                    setCandidate(null);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [id]);

    const shellClass =
        'mx-auto flex h-full min-h-0 w-full max-w-[1240px] flex-1 flex-col overflow-hidden px-4 pt-2 sm:px-6';

    if (loading) {
        return (
            <div className={shellClass}>
                <DetailPageBackRow className="mb-2" />
                <div className="flex h-full min-h-[320px] flex-1 items-center justify-center gap-2 text-gray-500">
                    <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
                    <span className="text-sm font-medium">Loading…</span>
                </div>
            </div>
        );
    }

    if (error || !candidate) {
        return (
            <div className={`${shellClass} items-center justify-center text-center`}>
                <DetailPageBackRow className="mb-2 self-start" />
                <p className="text-sm font-medium text-gray-700">{error || 'Candidate not found'}</p>
            </div>
        );
    }

    return (
        <div className={shellClass}>
            <DetailPageBackRow className="mb-2" />
            <ContactCandidatePanel
                fullPage
                candidate={candidate}
                initialTab="email"
                onClose={navigateBack}
                onViewCandidate={() => router.push(`/candidates?edit=${candidate.id}`)}
                onCandidateUpdated={setCandidate}
            />
        </div>
    );
}

export default function CandidateContactPage() {
    return (
        <Suspense
            fallback={
                <div className="flex h-full min-h-[320px] flex-1 items-center justify-center gap-2 text-gray-500">
                    <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
                    <span className="text-sm font-medium">Loading…</span>
                </div>
            }
        >
            <CandidateContactPageInner />
        </Suspense>
    );
}
