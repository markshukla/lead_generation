'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { ContactCandidatePanel } from '@/modules/candidates/components/ContactCandidatePanel';
import { candidateService, type Candidate } from '@/modules/candidates/services/candidateService';
import { getApiError } from '@/lib/apiUtils';

export default function CandidateContactPage() {
    const params = useParams();
    const router = useRouter();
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

    if (loading) {
        return (
            <div className="flex h-full min-h-[320px] flex-1 items-center justify-center gap-2 text-gray-500">
                <Loader2 className="h-6 w-6 animate-spin text-purple-600" />
                <span className="text-sm font-medium">Loading…</span>
            </div>
        );
    }

    if (error || !candidate) {
        return (
            <div className="flex h-full min-h-[320px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
                <p className="text-sm font-medium text-gray-700">{error || 'Candidate not found'}</p>
                <button
                    type="button"
                    onClick={() => router.push('/candidates')}
                    className="rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white hover:bg-purple-700"
                >
                    Back to Candidates
                </button>
            </div>
        );
    }

    return (
        <div className="mx-auto flex h-full min-h-0 w-full max-w-[1240px] flex-1 flex-col overflow-hidden">
            <ContactCandidatePanel
                fullPage
                candidate={candidate}
                initialTab="email"
                onClose={() => router.push('/candidates')}
                onViewCandidate={() => router.push(`/candidates?edit=${candidate.id}`)}
                onCandidateUpdated={setCandidate}
            />
        </div>
    );
}
