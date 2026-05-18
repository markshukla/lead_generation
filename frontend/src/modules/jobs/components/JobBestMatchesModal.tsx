'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Loader2, ChevronDown, ChevronLeft, ChevronRight, Plus, Share2, Trash2 } from 'lucide-react';
import { candidateService, type Candidate } from '@/modules/candidates/services/candidateService';
import type { Job } from '@/modules/jobs/services/jobsService';
import {
    fetchInterviewStageChoices,
    fetchJobScreeningOverview,
    saveInterviewQna,
    type InterviewStageChoice,
} from '@/modules/jobs/services/screeningService';
import type { JobScreeningQuestion, ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';
import { getApiError } from '@/lib/apiUtils';
import { Button } from '@/components/ui/Button';
import { CandidateStatusSelect } from '@/modules/candidates/components/CandidateStatusSelect';
import { candidateKeys, invalidateCandidatePipelineCaches } from '@/modules/candidates/queryKeys';

const PAGE_SIZE = 10;
const INTERVIEW_ROUNDS = ['', 'HR', 'L1', 'L2', 'Manager', 'Final'] as const;
const INTERVIEW_STATUSES = ['', 'scheduled', 'completed', 'rejected', 'selected'] as const;

type Props = {
    job: Job | null;
    open: boolean;
    onClose: () => void;
    /** Fires after QnA save when candidate status / match counts may have changed. */
    onPipelineChanged?: () => void;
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

function emptyInterviewDetail() {
    return {
        id: null,
        interview_round: '',
        interview_status: '',
        candidate_answer: [],
    };
}

function newClientQuestion(): JobScreeningQuestion {
    return {
        id: `new-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`,
        question: '',
        answer: '',
        rating: null,
        remarks: '',
        stage: '',
    };
}

function cloneRow(row: ScreeningOverviewRow): ScreeningOverviewRow {
    return {
        ...row,
        interview_detail: row.interview_detail ? { ...row.interview_detail } : emptyInterviewDetail(),
        questions: row.questions.map((q) => ({ ...q })),
    };
}

function screeningRowFromCandidate(candidate: Candidate): ScreeningOverviewRow | null {
    const id = candidateNumericId(candidate);
    if (id === null) return null;
    return {
        candidate_id: id,
        candidate_name: candidate.full_name?.trim() || `Candidate ${id}`,
        candidate_email: candidate.primary_email?.trim() || null,
        candidate_status: candidate.status,
        interview_detail: emptyInterviewDetail(),
        questions: [],
    };
}

function hasScreeningContent(row: ScreeningOverviewRow | null): boolean {
    if (!row) return false;
    const detail = row.interview_detail;
    return Boolean(
        detail?.id ||
            detail?.interview_round ||
            detail?.interview_status ||
            row.questions.some((q) => q.question.trim() || q.answer.trim() || q.remarks.trim() || q.stage.trim() || q.rating != null),
    );
}

type CandidateScreeningPanelProps = {
    row: ScreeningOverviewRow | null;
    loading: boolean;
    error: string;
    stageChoices: InterviewStageChoice[];
    saving: boolean;
    saveError: string;
    saveMessage: string;
    onDetailChange: (patch: Partial<NonNullable<ScreeningOverviewRow['interview_detail']>>) => void;
    onQuestionChange: (qid: number | string, patch: Partial<JobScreeningQuestion>) => void;
    onAddQuestion: () => void;
    onRemoveQuestion: (qid: number | string) => void;
    onSave: () => void;
};

function CandidateScreeningPanel({
    row,
    loading,
    error,
    stageChoices,
    saving,
    saveError,
    saveMessage,
    onDetailChange,
    onQuestionChange,
    onAddQuestion,
    onRemoveQuestion,
    onSave,
}: CandidateScreeningPanelProps) {
    const detail = row?.interview_detail ?? emptyInterviewDetail();

    if (loading) {
        return (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-purple-100 bg-purple-50/30 py-8 text-sm text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin text-purple-600" />
                Loading screening QnA…
            </div>
        );
    }

    if (error) {
        return (
            <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">
                {error}
            </div>
        );
    }

    if (!row) {
        return (
            <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-600">
                No screening data found for this candidate.
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-xl border border-purple-100 bg-white shadow-sm transition-all duration-200">
            <div className="space-y-4 p-4 sm:p-5">
                {saveError && (
                    <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-800">
                        {saveError}
                    </div>
                )}
                {saveMessage && (
                    <div className="rounded-lg border border-green-100 bg-green-50 px-3 py-2 text-sm text-green-800" role="status">
                        {saveMessage}
                    </div>
                )}

                <section>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Interview Summary
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block">
                            <span className="mb-1 block text-xs font-medium text-gray-600">Interview Round</span>
                            <select
                                className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                value={detail.interview_round}
                                onChange={(e) => onDetailChange({ interview_round: e.target.value })}
                            >
                                {INTERVIEW_ROUNDS.map((v) => (
                                    <option key={v || 'none'} value={v}>
                                        {v || '— Select —'}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="block">
                            <span className="mb-1 block text-xs font-medium text-gray-600">Interview Status</span>
                            <select
                                className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                value={detail.interview_status}
                                onChange={(e) => onDetailChange({ interview_status: e.target.value })}
                            >
                                {INTERVIEW_STATUSES.map((v) => (
                                    <option key={v || 'none'} value={v}>
                                        {v || '— Select —'}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                </section>

                <section>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                            Screening Questions
                        </h3>
                        <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={onAddQuestion}>
                            <Plus className="h-4 w-4" />
                            Add Question
                        </Button>
                    </div>

                    {row.questions.length === 0 ? (
                        <p className="rounded-lg bg-gray-50 py-6 text-center text-sm text-gray-500">
                            No questions yet. Add rows for screening Q&amp;A.
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {row.questions.map((q, index) => (
                                <div key={String(q.id)} className="rounded-lg border border-gray-100 bg-gray-50/50 p-3">
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                        <span className="text-xs font-semibold uppercase tracking-wide text-purple-700">
                                            Q{index + 1}
                                        </span>
                                        <button
                                            type="button"
                                            className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                                            title="Remove question"
                                            onClick={() => onRemoveQuestion(q.id)}
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                    <div className="grid gap-3 lg:grid-cols-2">
                                        <label className="block">
                                            <span className="mb-1 block text-xs font-medium text-gray-600">Question</span>
                                            <textarea
                                                className="min-h-[72px] w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                value={q.question}
                                                onChange={(e) => onQuestionChange(q.id, { question: e.target.value })}
                                            />
                                        </label>
                                        <label className="block">
                                            <span className="mb-1 block text-xs font-medium text-gray-600">Candidate Answer</span>
                                            <textarea
                                                className="min-h-[72px] w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                value={q.answer}
                                                onChange={(e) => onQuestionChange(q.id, { answer: e.target.value })}
                                            />
                                        </label>
                                    </div>
                                    <div className="mt-3 grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)]">
                                        <label className="block">
                                            <span className="mb-1 block text-xs font-medium text-gray-600">Rating</span>
                                            <input
                                                type="number"
                                                min={1}
                                                max={10}
                                                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                value={q.rating ?? ''}
                                                placeholder="—"
                                                onChange={(e) => {
                                                    const raw = e.target.value;
                                                    const n = raw === '' ? null : Number(raw);
                                                    onQuestionChange(q.id, {
                                                        rating: n !== null && Number.isFinite(n) ? n : null,
                                                    });
                                                }}
                                            />
                                        </label>
                                        <label className="block">
                                            <span className="mb-1 block text-xs font-medium text-gray-600">Stage</span>
                                            <select
                                                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                value={q.stage}
                                                onChange={(e) => onQuestionChange(q.id, { stage: e.target.value })}
                                            >
                                                <option value="">— Select —</option>
                                                {stageChoices.map((choice) => (
                                                    <option key={choice.value} value={choice.value}>
                                                        {choice.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className="block">
                                            <span className="mb-1 block text-xs font-medium text-gray-600">Remarks</span>
                                            <input
                                                className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                value={q.remarks}
                                                onChange={(e) => onQuestionChange(q.id, { remarks: e.target.value })}
                                            />
                                        </label>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-purple-50 bg-purple-50/40 px-4 py-3 sm:px-5">
                <Button type="button" variant="primary" disabled={saving || !hasScreeningContent(row)} onClick={onSave}>
                    {saving ? (
                        <span className="inline-flex items-center gap-2">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Saving…
                        </span>
                    ) : (
                        'Save'
                    )}
                </Button>
            </div>
        </div>
    );
}

export function JobBestMatchesModal({ job, open, onClose, onPipelineChanged }: Props) {
    const [page, setPage] = useState(1);
    const [selectAllError, setSelectAllError] = useState('');
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [selectingAllMatches, setSelectingAllMatches] = useState(false);
    const [shareFeedback, setShareFeedback] = useState<string | null>(null);
    const [expandedCandidateId, setExpandedCandidateId] = useState<number | null>(null);
    const [draftsByCandidate, setDraftsByCandidate] = useState<Record<number, ScreeningOverviewRow>>({});
    const [savingCandidateId, setSavingCandidateId] = useState<number | null>(null);
    const [panelSaveError, setPanelSaveError] = useState('');
    const [panelSaveMessage, setPanelSaveMessage] = useState('');
    const headerCheckboxRef = useRef<HTMLInputElement>(null);
    const selectedCandidateLabelsRef = useRef<Map<number, string>>(new Map());
    const queryClient = useQueryClient();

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

    const stageChoicesQuery = useQuery({
        queryKey: ['interviewStageChoices'],
        enabled: open && expandedCandidateId !== null,
        staleTime: 5 * 60_000,
        queryFn: async ({ signal }) => fetchInterviewStageChoices(signal),
    });

    const screeningQuery = useQuery({
        queryKey: ['candidateScreening', jobIdNum, expandedCandidateId],
        enabled: open && Number.isFinite(jobIdNum) && jobIdNum > 0 && expandedCandidateId !== null,
        staleTime: 60_000,
        queryFn: async ({ signal }) => {
            const rows = await fetchJobScreeningOverview(jobIdNum, signal);
            const apiRow = rows.find((r) => r.candidate_id === expandedCandidateId);
            if (apiRow) return apiRow;
            const candidate = candidates.find((c) => candidateNumericId(c) === expandedCandidateId);
            return candidate ? screeningRowFromCandidate(candidate) : null;
        },
    });

    useEffect(() => {
        if (!open) {
            setSelectedIds(new Set());
            setPage(1);
            setSelectingAllMatches(false);
            setShareFeedback(null);
            setSelectAllError('');
            setExpandedCandidateId(null);
            setDraftsByCandidate({});
            setSavingCandidateId(null);
            setPanelSaveError('');
            setPanelSaveMessage('');
            selectedCandidateLabelsRef.current.clear();
            return;
        }
        setSelectedIds(new Set());
        setPage(1);
        setShareFeedback(null);
        setSelectAllError('');
        setExpandedCandidateId(null);
        setDraftsByCandidate({});
        setSavingCandidateId(null);
        setPanelSaveError('');
        setPanelSaveMessage('');
        selectedCandidateLabelsRef.current.clear();
    }, [open, job?.id]);

    useEffect(() => {
        setExpandedCandidateId(null);
        setDraftsByCandidate({});
        setPanelSaveError('');
        setPanelSaveMessage('');
    }, [page]);

    useEffect(() => {
        if (expandedCandidateId === null || !screeningQuery.data) return;
        const row = screeningQuery.data;
        setDraftsByCandidate((prev) => {
            if (prev[expandedCandidateId]) return prev;
            return { ...prev, [expandedCandidateId]: cloneRow(row) };
        });
    }, [expandedCandidateId, screeningQuery.data]);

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

    const toggleSelection = useCallback((id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const toggleExpandedCandidate = useCallback(
        (id: number) => {
            const closing = expandedCandidateId === id;
            setPanelSaveError('');
            setPanelSaveMessage('');
            setDraftsByCandidate((prev) => {
                const next = { ...prev };
                if (expandedCandidateId !== null) delete next[expandedCandidateId];
                return next;
            });
            setExpandedCandidateId(closing ? null : id);
        },
        [expandedCandidateId],
    );

    const updateExpandedDetail = useCallback(
        (patch: Partial<NonNullable<ScreeningOverviewRow['interview_detail']>>) => {
            if (expandedCandidateId === null) return;
            setDraftsByCandidate((prev) => {
                const row = prev[expandedCandidateId];
                if (!row) return prev;
                const base = row.interview_detail ?? emptyInterviewDetail();
                return {
                    ...prev,
                    [expandedCandidateId]: {
                        ...row,
                        interview_detail: { ...base, ...patch },
                    },
                };
            });
        },
        [expandedCandidateId],
    );

    const updateExpandedQuestion = useCallback(
        (qid: number | string, patch: Partial<JobScreeningQuestion>) => {
            if (expandedCandidateId === null) return;
            setDraftsByCandidate((prev) => {
                const row = prev[expandedCandidateId];
                if (!row) return prev;
                return {
                    ...prev,
                    [expandedCandidateId]: {
                        ...row,
                        questions: row.questions.map((q) => (q.id === qid ? { ...q, ...patch } : q)),
                    },
                };
            });
        },
        [expandedCandidateId],
    );

    const addExpandedQuestion = useCallback(() => {
        if (expandedCandidateId === null) return;
        setDraftsByCandidate((prev) => {
            const row = prev[expandedCandidateId];
            if (!row) return prev;
            return {
                ...prev,
                [expandedCandidateId]: {
                    ...row,
                    questions: [...row.questions, newClientQuestion()],
                },
            };
        });
    }, [expandedCandidateId]);

    const removeExpandedQuestion = useCallback(
        (qid: number | string) => {
            if (expandedCandidateId === null) return;
            setDraftsByCandidate((prev) => {
                const row = prev[expandedCandidateId];
                if (!row) return prev;
                return {
                    ...prev,
                    [expandedCandidateId]: {
                        ...row,
                        questions: row.questions.filter((q) => q.id !== qid),
                    },
                };
            });
        },
        [expandedCandidateId],
    );

    const saveExpandedScreening = useCallback(async () => {
        if (!jobIdNum || expandedCandidateId === null || savingCandidateId !== null) return;
        const row = draftsByCandidate[expandedCandidateId];
        if (!row) return;

        const detail = row.interview_detail ?? emptyInterviewDetail();
        const questions = row.questions
            .map((q) => ({
                ...q,
                question: q.question.trim(),
                answer: q.answer.trim(),
                remarks: q.remarks.trim(),
                stage: q.stage.trim(),
            }))
            .filter((q) => q.question || q.answer || q.remarks || q.stage || q.rating != null);

        const shouldSave = Boolean(detail.id || detail.interview_round || detail.interview_status || questions.length > 0);
        if (!shouldSave) {
            setPanelSaveMessage('Nothing to save yet.');
            return;
        }

        setSavingCandidateId(expandedCandidateId);
        setPanelSaveError('');
        setPanelSaveMessage('');
        try {
            const saved = await saveInterviewQna({
                id: detail.id,
                candidate: row.candidate_id,
                job: jobIdNum,
                interview_round: detail.interview_round || 'HR',
                interview_status: detail.interview_status || 'scheduled',
                candidate_answer: questions,
            });

            const savedRow: ScreeningOverviewRow = {
                ...row,
                candidate_status: saved.candidate_status ?? row.candidate_status,
                interview_detail: saved,
                questions: saved.candidate_answer,
            };
            setDraftsByCandidate((prev) => ({ ...prev, [row.candidate_id]: savedRow }));
            queryClient.setQueryData(['candidateScreening', jobIdNum, row.candidate_id], savedRow);
            setPanelSaveMessage('Screening QnA saved.');
            await invalidateCandidatePipelineCaches(queryClient, { jobId: jobIdNum });
            onPipelineChanged?.();
            await listQuery.refetch();
        } catch (err) {
            setPanelSaveError(getApiError(err) || 'Failed to save screening QnA.');
        } finally {
            setSavingCandidateId(null);
        }
    }, [
        draftsByCandidate,
        expandedCandidateId,
        jobIdNum,
        listQuery,
        onPipelineChanged,
        queryClient,
        savingCandidateId,
    ]);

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
                className="flex max-h-[85vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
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
                        <div className="overflow-x-auto">
                        <table className="w-full min-w-[820px] text-left text-sm">
                            <thead className="sticky top-0 bg-white text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                                <tr className="border-b border-gray-100">
                                    <th className="w-9 py-2 pr-2">
                                        <span className="sr-only">Expand</span>
                                    </th>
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
                                    const isExpanded = nid !== null && expandedCandidateId === nid;
                                    const activeDraft = nid !== null ? draftsByCandidate[nid] ?? (isExpanded ? screeningQuery.data ?? null : null) : null;
                                    const panelError =
                                        isExpanded && screeningQuery.isError && screeningQuery.error
                                            ? getApiError(screeningQuery.error) || 'Failed to load screening QnA.'
                                            : '';
                                    return (
                                        <Fragment key={String(c.id)}>
                                            <tr
                                                key={String(c.id)}
                                                className="cursor-pointer border-b border-gray-50 transition hover:bg-purple-50/30"
                                                onClick={() => {
                                                    if (nid !== null) toggleExpandedCandidate(nid);
                                                }}
                                            >
                                                <td className="py-2.5 pr-2 align-middle">
                                                    {nid !== null ? (
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-purple-50 hover:text-purple-700 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                            aria-expanded={isExpanded}
                                                            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} screening QnA for ${c.full_name || 'candidate'}`}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                toggleExpandedCandidate(nid);
                                                            }}
                                                        >
                                                            {isExpanded ? (
                                                                <ChevronDown className="h-4 w-4" />
                                                            ) : (
                                                                <ChevronRight className="h-4 w-4" />
                                                            )}
                                                        </button>
                                                    ) : (
                                                        <span className="text-gray-300">—</span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 pr-2 align-middle">
                                                    {nid !== null ? (
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => toggleSelection(nid)}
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
                                                        onClick={(e) => e.stopPropagation()}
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
                                            {isExpanded && (
                                                <tr key={`${String(c.id)}-screening`} className="border-b border-purple-100 bg-purple-50/20">
                                                    <td colSpan={7} className="px-2 py-3 sm:px-4">
                                                        <CandidateScreeningPanel
                                                            row={activeDraft}
                                                            loading={screeningQuery.isLoading || (screeningQuery.isFetching && !activeDraft)}
                                                            error={panelError}
                                                            stageChoices={stageChoicesQuery.data ?? []}
                                                            saving={savingCandidateId === nid}
                                                            saveError={panelSaveError}
                                                            saveMessage={panelSaveMessage}
                                                            onDetailChange={updateExpandedDetail}
                                                            onQuestionChange={updateExpandedQuestion}
                                                            onAddQuestion={addExpandedQuestion}
                                                            onRemoveQuestion={removeExpandedQuestion}
                                                            onSave={() => void saveExpandedScreening()}
                                                        />
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                        </div>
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
