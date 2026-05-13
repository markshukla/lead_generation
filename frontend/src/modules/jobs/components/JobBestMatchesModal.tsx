'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { X, Loader2, ChevronLeft, ChevronRight, Share2 } from 'lucide-react';
import { candidateService, type Candidate } from '@/modules/candidates/services/candidateService';
import type { Job } from '@/modules/jobs/services/jobsService';
import { getApiError } from '@/lib/apiUtils';
import { Button } from '@/components/ui/Button';
import { CandidateStatusSelect } from '@/modules/candidates/components/CandidateStatusSelect';
import { candidateKeys } from '@/modules/candidates/queryKeys';

const PAGE_SIZE = 10;

type Props = {
    job: Job | null;
    open: boolean;
    onClose: () => void;
};

function candidateNumericId(c: Candidate): number | null {
    const n = Number(c.id);
    return Number.isFinite(n) ? n : null;
}

function parseListResponse(res: unknown): { rows: Candidate[]; count: number } {
    let rows: Candidate[] = [];
    let count = 0;
    if (Array.isArray(res)) {
        rows = res;
        count = res.length;
    } else if (res && typeof res === 'object' && 'results' in res && Array.isArray((res as { results: unknown }).results)) {
        const r = res as { results: Candidate[]; count?: number };
        rows = r.results;
        count = r.count ?? rows.length;
    }
    return { rows, count };
}

function rememberCandidateShareLabel(labelMap: Map<number, string>, c: Candidate) {
    const id = candidateNumericId(c);
    if (id === null) return;
    const name = c.full_name?.trim() || `Candidate ${id}`;
    const email = c.primary_email?.trim();
    labelMap.set(id, email ? `${name} — ${email}` : name);
}

export function JobBestMatchesModal({ job, open, onClose }: Props) {
    const [page, setPage] = useState(1);
    const [selectAllError, setSelectAllError] = useState('');
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [selectingAllMatches, setSelectingAllMatches] = useState(false);
    const [shareFeedback, setShareFeedback] = useState<string | null>(null);
    const headerCheckboxRef = useRef<HTMLInputElement>(null);
    const selectedCandidateLabelsRef = useRef<Map<number, string>>(new Map());

    const jobIdNum = job?.id != null ? Number(job.id) : 0;
    const listQuery = useQuery({
        queryKey: candidateKeys.bestMatch(jobIdNum, page, PAGE_SIZE),
        enabled: open && Number.isFinite(jobIdNum) && jobIdNum > 0,
        queryFn: async ({ signal }) => {
            const res = await candidateService.getCandidates(
                { best_match_job: jobIdNum, page },
                { signal },
            );
            return parseListResponse(res);
        },
    });

    const candidates = listQuery.data?.rows ?? [];
    const totalCount = listQuery.data?.count ?? 0;
    const loading = listQuery.isLoading || listQuery.isFetching;
    const listFetchError =
        listQuery.isError && listQuery.error ? getApiError(listQuery.error) || 'Failed to load candidates.' : '';
    const error = listFetchError || selectAllError;

    useEffect(() => {
        if (!open) {
            setSelectedIds(new Set());
            setPage(1);
            setSelectingAllMatches(false);
            setShareFeedback(null);
            setSelectAllError('');
            selectedCandidateLabelsRef.current.clear();
            return;
        }
        setSelectedIds(new Set());
        setPage(1);
        setShareFeedback(null);
        setSelectAllError('');
        selectedCandidateLabelsRef.current.clear();
    }, [open, job?.id]);

    useEffect(() => {
        for (const c of candidates) {
            rememberCandidateShareLabel(selectedCandidateLabelsRef.current, c);
        }
    }, [candidates]);

    const pageIds = useMemo(
        () =>
            candidates
                .map((c) => candidateNumericId(c))
                .filter((id): id is number => id !== null),
        [candidates],
    );

    const allOnPageSelected =
        pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
    const someOnPageSelected = pageIds.some((id) => selectedIds.has(id));

    useEffect(() => {
        const el = headerCheckboxRef.current;
        if (!el) return;
        el.indeterminate = someOnPageSelected && !allOnPageSelected;
    }, [someOnPageSelected, allOnPageSelected]);

    const togglePageSelection = useCallback(() => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (allOnPageSelected) {
                for (const id of pageIds) next.delete(id);
            } else {
                for (const id of pageIds) next.add(id);
            }
            return next;
        });
    }, [allOnPageSelected, pageIds]);

    const toggleRow = useCallback((id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const selectAllMatchingCandidates = useCallback(async () => {
        if (!job?.id || totalCount === 0) return;
        const jid = Number(job.id);
        const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
        setSelectingAllMatches(true);
        setSelectAllError('');
        try {
            const merged = new Set(selectedIds);
            for (let p = 1; p <= totalPages; p++) {
                const res = await candidateService.getCandidates({
                    best_match_job: jid,
                    page: p,
                });
                const { rows } = parseListResponse(res);
                for (const c of rows) {
                    const id = candidateNumericId(c);
                    if (id !== null) {
                        merged.add(id);
                        rememberCandidateShareLabel(selectedCandidateLabelsRef.current, c);
                    }
                }
            }
            setSelectedIds(merged);
        } catch (e) {
            setSelectAllError(getApiError(e) || 'Failed to select all matches.');
        } finally {
            setSelectingAllMatches(false);
        }
    }, [job?.id, totalCount, selectedIds]);

    const clearSelection = useCallback(() => {
        setSelectedIds(new Set());
    }, []);

    useEffect(() => {
        if (!shareFeedback) return;
        const t = window.setTimeout(() => setShareFeedback(null), 2500);
        return () => window.clearTimeout(t);
    }, [shareFeedback]);

    const shareSelected = useCallback(async () => {
        if (!job || selectedIds.size === 0) return;
        const roleTitle = job.client_job_designation ?? job.industry_designation ?? 'Role';
        const company = job.lead?.company_name?.trim() || 'Company';
        const header = `Best matches — ${company} · ${roleTitle}`;
        const ids = [...selectedIds].sort((a, b) => a - b);
        const lines = ids.map((id) => {
            const line = selectedCandidateLabelsRef.current.get(id);
            return line ? `• ${line}` : `• Candidate ID ${id}`;
        });
        const text = `${header}\n${lines.join('\n')}`;

        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: 'Best matches', text });
                return;
            } catch (err) {
                const name = err instanceof Error ? err.name : '';
                if (name === 'AbortError') return;
            }
        }

        try {
            await navigator.clipboard.writeText(text);
            setShareFeedback('Summary copied to clipboard.');
        } catch {
            setShareFeedback('Could not copy — try again or share manually.');
        }
    }, [job, selectedIds]);

    if (!open || !job) return null;

    const title = job.client_job_designation ?? job.industry_designation ?? 'Job';
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    const showingFrom = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const showingTo = Math.min(page * PAGE_SIZE, totalCount);
    const allMatchesSelected = totalCount > 0 && selectedIds.size === totalCount;

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
            <div
                className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="best-matches-title"
            >
                <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
                    <div className="min-w-0">
                        <h2 id="best-matches-title" className="text-lg font-semibold text-gray-900">
                            Best matches
                        </h2>
                        <p className="mt-0.5 truncate text-sm text-gray-500" title={`${job.lead?.company_name ?? ''} — ${title}`}>
                            <span className="font-medium text-gray-700">{job.lead?.company_name ?? 'Company'}</span>
                            {' · '}
                            {title}
                        </p>
                        <p className="mt-2 text-[11px] text-gray-400">
                            Includes anyone linked to this posting from a candidate profile (Edit / Add) plus role/title
                            matches (substring on designation and title fields). If the posting has a minimum experience,
                            matched candidates must meet that floor only—the job’s maximum experience is not applied.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="shrink-0 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Close"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
                    {error && (
                        <div className="mb-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {error}
                        </div>
                    )}
                    {totalCount > 0 && (
                        <div className="mb-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/80 px-3 py-2 text-xs text-gray-600">
                                <span>
                                    {selectedIds.size === 0 ? (
                                        'No candidates selected.'
                                    ) : allMatchesSelected ? (
                                        <>
                                            All <strong className="text-gray-800">{totalCount}</strong> matches selected
                                        </>
                                    ) : (
                                        <>
                                            <strong className="text-gray-800">{selectedIds.size}</strong> selected
                                        </>
                                    )}
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                    {selectedIds.size > 0 && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={loading || selectingAllMatches}
                                            onClick={() => void shareSelected()}
                                            className="h-7 gap-1 text-xs text-blue-600 border-blue-200 hover:bg-blue-50"
                                            aria-label="Share selected candidates"
                                        >
                                            <Share2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                                            Share
                                        </Button>
                                    )}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={
                                            loading ||
                                            selectingAllMatches ||
                                            totalCount === 0 ||
                                            allMatchesSelected
                                        }
                                        onClick={() => void selectAllMatchingCandidates()}
                                        className="h-7 text-xs"
                                    >
                                        {selectingAllMatches ? (
                                            <span className="inline-flex items-center gap-1">
                                                <Loader2 className="h-3 w-3 animate-spin" />
                                                Selecting…
                                            </span>
                                        ) : (
                                            `Select all ${totalCount} matches`
                                        )}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={selectedIds.size === 0}
                                        onClick={clearSelection}
                                        className="h-7 text-xs text-gray-600"
                                    >
                                        Clear
                                    </Button>
                                </div>
                            </div>
                            {shareFeedback && (
                                <p className="text-xs text-emerald-700" role="status">
                                    {shareFeedback}
                                </p>
                            )}
                        </div>
                    )}
                    {listQuery.isLoading && candidates.length === 0 ? (
                        <div className="flex justify-center py-12 text-gray-500">
                            <Loader2 className="h-8 w-8 animate-spin" />
                        </div>
                    ) : !listQuery.isError && candidates.length === 0 ? (
                        <p className="py-8 text-center text-sm text-gray-500">No matching candidates in your pool.</p>
                    ) : (
                        <table className="w-full text-left text-sm">
                            <thead className="sticky top-0 bg-white text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                                <tr className="border-b border-gray-100">
                                    <th className="w-10 py-2 pr-2">
                                        <input
                                            ref={headerCheckboxRef}
                                            type="checkbox"
                                            checked={allOnPageSelected}
                                            onChange={togglePageSelection}
                                            disabled={loading || pageIds.length === 0}
                                            className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                                            aria-label="Select all on this page"
                                        />
                                    </th>
                                    <th className="py-2 pr-3">Name</th>
                                    <th className="py-2 pr-3">Email</th>
                                    <th className="min-w-[8.5rem] py-2 pr-3">Status</th>
                                    <th className="py-2 pr-3">Current title</th>
                                    <th className="py-2 text-right">Yrs exp</th>
                                </tr>
                            </thead>
                            <tbody>
                                {candidates.map((c) => {
                                    const nid = candidateNumericId(c);
                                    const checked = nid !== null && selectedIds.has(nid);
                                    return (
                                        <tr key={String(c.id)} className="border-b border-gray-50 last:border-0">
                                            <td className="py-2.5 pr-2 align-middle">
                                                {nid !== null ? (
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleRow(nid)}
                                                        disabled={loading}
                                                        className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                                                        aria-label={`Select ${c.full_name || 'candidate'}`}
                                                        onClick={(e) => e.stopPropagation()}
                                                    />
                                                ) : (
                                                    <span className="text-gray-300">—</span>
                                                )}
                                            </td>
                                            <td className="py-2.5 pr-3 font-medium text-gray-900">
                                                <Link
                                                    href={`/candidates/${String(c.id)}/contact`}
                                                    className="text-purple-700 hover:underline"
                                                >
                                                    {c.full_name || '—'}
                                                </Link>
                                            </td>
                                            <td className="max-w-[10rem] truncate py-2.5 pr-3 text-gray-600" title={c.primary_email}>
                                                {c.primary_email || '—'}
                                            </td>
                                            <td className="py-2.5 pr-3 align-middle" onClick={(e) => e.stopPropagation()}>
                                                <CandidateStatusSelect candidateId={c.id} status={c.status || 'new'} />
                                            </td>
                                            <td className="max-w-[10rem] truncate py-2.5 pr-3 text-gray-600" title={c.current_title}>
                                                {c.current_title || '—'}
                                            </td>
                                            <td className="py-2.5 text-right text-gray-600">
                                                {c.years_of_experience != null ? String(c.years_of_experience) : '—'}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>

                {totalCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-3">
                        <p className="text-xs text-gray-500">
                            Showing {showingFrom}–{showingTo} of {totalCount}
                        </p>
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={loading || page <= 1}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                className="gap-1"
                            >
                                <ChevronLeft className="h-4 w-4" />
                                Prev
                            </Button>
                            <span className="text-xs text-gray-500">
                                {page} / {totalPages}
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={loading || page >= totalPages}
                                onClick={() => setPage((p) => p + 1)}
                                className="gap-1"
                            >
                                Next
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
