'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { X, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { AddCandidateModal, type AddCandidateBulkContext } from '@/app/(dashboard)/candidates/AddCandidateModal';
import { candidateService, type CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import type { BulkQueueItem, BulkImportFinishSummary } from './bulkImportTypes';
import { parseResumesBatched } from './parseResumeBatched';
import { mergeAutofillResultIntoForm } from './mergeAutofillFromParseResult';
import { buildCandidateForm } from '@/modules/candidates/candidateFormUtils';
import { getApiError } from '@/lib/apiUtils';
import { jobsService, type Job } from '@/modules/jobs/services/jobsService';
import { BulkJobLinkSelectors } from './BulkJobLinkSelectors';

type Phase = 'parsing' | 'review' | 'finalizing' | 'summary';

type SavedRow = {
    form: CreateCandidatePayload;
    resumeFile: File;
    offerLetterFile: File | null;
    candidateId?: number;
};

function collectDraftIdsFromPerIndex(
    n: number,
    per: Record<number, SavedRow | 'skipped' | null | undefined>,
): number[] {
    const ids: number[] = [];
    for (let j = 0; j < n; j++) {
        const s = per[j];
        if (s && s !== 'skipped' && typeof s.candidateId === 'number') {
            ids.push(s.candidateId);
        }
    }
    return ids;
}

export function BulkImportModal({
    open,
    onClose,
    files,
    onImportComplete,
}: {
    open: boolean;
    onClose: () => void;
    files: File[] | null;
    onImportComplete: () => void;
}) {
    const [phase, setPhase] = useState<Phase>('parsing');
    const [parseProgress, setParseProgress] = useState({ done: 0, total: 0 });
    const [queue, setQueue] = useState<BulkQueueItem[]>([]);
    const [reviewNav, setReviewNav] = useState<{
        currentIndex: number;
        perIndex: Record<number, SavedRow | 'skipped' | null>;
    }>({ currentIndex: 0, perIndex: {} });
    const advanceLockRef = useRef(false);
    const reviewNavRef = useRef(reviewNav);
    const [summary, setSummary] = useState<BulkImportFinishSummary | null>(null);
    const [commitLabel, setCommitLabel] = useState('Completing bulk upload…');
    const runIdRef = useRef(0);

    const [importJobs, setImportJobs] = useState<Job[]>([]);
    const [importJobsError, setImportJobsError] = useState<string | null>(null);
    const [sessionLeadId, setSessionLeadId] = useState<number | ''>('');
    const [sessionJobId, setSessionJobId] = useState<number | ''>('');

    useEffect(() => {
        reviewNavRef.current = reviewNav;
    }, [reviewNav]);

    const reset = useCallback(() => {
        setPhase('parsing');
        setParseProgress({ done: 0, total: 0 });
        setQueue([]);
        setReviewNav({ currentIndex: 0, perIndex: {} });
        advanceLockRef.current = false;
        setSummary(null);
        setCommitLabel('Completing bulk upload…');
        setImportJobs([]);
        setImportJobsError(null);
        setSessionLeadId('');
        setSessionJobId('');
    }, []);

    useEffect(() => {
        if (!open) {
            reset();
            return;
        }
        if (!files?.length) return;
        const run = ++runIdRef.current;
        reset();
        setPhase('parsing');
        setParseProgress({ done: 0, total: files.length });

        void (async () => {
            const items = await parseResumesBatched(files, {
                onProgress: (done, total) => {
                    if (runIdRef.current !== run) return;
                    setParseProgress({ done, total });
                },
            });
            if (runIdRef.current !== run) return;
            setQueue(items);
            setPhase('review');
            const init: Record<number, SavedRow | 'skipped' | null> = {};
            for (let i = 0; i < items.length; i++) init[i] = null;
            setReviewNav({ currentIndex: 0, perIndex: init });
        })();
    }, [open, files, reset]);

    useEffect(() => {
        if (!open || phase !== 'review') return;
        let cancelled = false;
        void (async () => {
            try {
                const aggregated: Job[] = [];
                for (let page = 1; page <= 50; page += 1) {
                    const res = await jobsService.getJobs({ page, size: 100 });
                    if (cancelled) return;
                    aggregated.push(...(res.results ?? []));
                    if (!res.next) break;
                }
                setImportJobs(aggregated);
                setImportJobsError(null);
            } catch (e) {
                if (!cancelled) {
                    setImportJobs([]);
                    setImportJobsError(getApiError(e));
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, phase]);

    const runResumeBulkUpload = useCallback(
        async (perIndexSnapshot: Record<number, SavedRow | 'skipped' | null>, label: string) => {
            const ids = collectDraftIdsFromPerIndex(queue.length, perIndexSnapshot);
            setCommitLabel(label);
            setPhase('finalizing');
            try {
                const { updated } = await candidateService.resumeBulkUpload(ids);
                setSummary({ completedCandidates: updated });
                setPhase('summary');
                onImportComplete();
            } catch (e) {
                setSummary({
                    completedCandidates: 0,
                    resumeBulkUploadError: getApiError(e),
                    pendingResumeBulkUploadIds: ids.length ? ids : undefined,
                });
                setPhase('summary');
            }
        },
        [queue.length, onImportComplete],
    );

    const handleSaveAndNext = useCallback(
        async (payload: {
            form: CreateCandidatePayload;
            resumeFile: File;
            offerLetterFile: File | null;
            jobDescriptionId?: number;
        }) => {
            if (advanceLockRef.current) return;
            const nav = reviewNavRef.current;
            const i = nav.currentIndex;
            const n = queue.length;
            if (!n || i < 0 || i >= n) return;

            advanceLockRef.current = true;
            try {
                const item = queue[i]!;
                const formDraft: CreateCandidatePayload = { ...payload.form, bulk_import_state: 'draft' };
                const linkId = payload.jobDescriptionId;
                if (linkId !== undefined && !Number.isNaN(Number(linkId))) {
                    formDraft.job_description_id = Number(linkId);
                }
                const priorRow = nav.perIndex[i];
                const existingId =
                    priorRow && priorRow !== 'skipped' && typeof priorRow.candidateId === 'number'
                        ? priorRow.candidateId
                        : undefined;

                const files = existingId
                    ? payload.offerLetterFile
                        ? { offer_letter: payload.offerLetterFile }
                        : undefined
                    : {
                          resume: item.file,
                          offer_letter: payload.offerLetterFile ?? undefined,
                      };

                let savedId: number;
                if (existingId) {
                    const updated = await candidateService.updateCandidate(existingId, formDraft, files, undefined);
                    savedId = Number(updated.id);
                } else {
                    const created = await candidateService.createCandidate(formDraft, {
                        resume: item.file,
                        offer_letter: payload.offerLetterFile ?? undefined,
                    });
                    savedId = Number(created.id);
                }

                const nextRow: SavedRow = {
                    form: { ...payload.form },
                    resumeFile: payload.resumeFile,
                    offerLetterFile: payload.offerLetterFile,
                    candidateId: savedId,
                };

                if (i < n - 1) {
                    setReviewNav((prev) => {
                        const p = { ...prev.perIndex, [i]: nextRow };
                        return { currentIndex: i + 1, perIndex: p };
                    });
                } else {
                    const p = { ...nav.perIndex, [i]: nextRow };
                    await runResumeBulkUpload(p, 'Completing bulk upload…');
                }
            } finally {
                advanceLockRef.current = false;
            }
        },
        [queue, runResumeBulkUpload],
    );

    const handleBulkSkip = useCallback(() => {
        if (advanceLockRef.current) return;
        advanceLockRef.current = true;
        setReviewNav((nav) => {
            const i = nav.currentIndex;
            const p = { ...nav.perIndex, [i]: 'skipped' as const };
            if (i < queue.length - 1) {
                queueMicrotask(() => {
                    advanceLockRef.current = false;
                });
                return { currentIndex: i + 1, perIndex: p };
            }
            setPhase('finalizing');
            queueMicrotask(() => {
                void runResumeBulkUpload(p, 'Completing bulk upload…').finally(() => {
                    advanceLockRef.current = false;
                });
            });
            // Avoid one frame of "skipped" on the last review step before completing bulk upload.
            return nav;
        });
    }, [queue.length, runResumeBulkUpload]);

    const handleBulkBack = useCallback(() => {
        setReviewNav((nav) => {
            if (nav.currentIndex <= 0) return nav;
            return { ...nav, currentIndex: nav.currentIndex - 1 };
        });
    }, []);

    const handleRetryResumeBulkUpload = useCallback(async () => {
        const pending = summary?.pendingResumeBulkUploadIds;
        if (!pending?.length) return;
        setCommitLabel('Retrying bulk upload…');
        setPhase('finalizing');
        try {
            const { updated } = await candidateService.resumeBulkUpload(pending);
            setSummary({ completedCandidates: updated });
            setPhase('summary');
            onImportComplete();
        } catch (e) {
            setSummary({
                completedCandidates: 0,
                resumeBulkUploadError: getApiError(e),
                pendingResumeBulkUploadIds: pending,
            });
            setPhase('summary');
        }
    }, [summary?.pendingResumeBulkUploadIds, onImportComplete]);

    if (!open) return null;

    if (phase === 'parsing') {
        return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
                <div
                    className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-label="Parsing resumes"
                >
                    <h2 className="text-lg font-bold text-gray-900">Reading resumes</h2>
                    <p className="mt-1 text-sm text-gray-500">
                        {parseProgress.total > 0
                            ? `Parsed ${parseProgress.done} of ${parseProgress.total}…`
                            : 'Starting…'}
                    </p>
                    <div className="mt-6 flex justify-center">
                        <Loader2 className="h-10 w-10 animate-spin text-purple-600" />
                    </div>
                </div>
            </div>
        );
    }

    if (phase === 'finalizing') {
        return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
                <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-2xl" role="dialog" aria-label="Completing bulk upload">
                    <h2 className="text-lg font-bold text-gray-900">Saving to database</h2>
                    <p className="mt-1 text-sm text-gray-500">{commitLabel}</p>
                    <div className="mt-6 flex justify-center">
                        <Loader2 className="h-10 w-10 animate-spin text-purple-600" />
                    </div>
                </div>
            </div>
        );
    }

    if (phase === 'summary' && summary) {
        return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
                <div
                    className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="flex items-start justify-between gap-3">
                        <h2 className="text-lg font-bold text-gray-900">Import finished</h2>
                        <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100" aria-label="Close">
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                    <div className="mt-4 space-y-3 text-sm">
                        {!summary.resumeBulkUploadError && (
                            <p className="flex items-center gap-2 text-emerald-700">
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                Bulk upload completed: {summary.completedCandidates} candidate
                                {summary.completedCandidates === 1 ? '' : 's'}
                            </p>
                        )}
                        {summary.resumeBulkUploadError && (
                            <div>
                                <p className="mb-2 flex items-center gap-2 text-red-600">
                                    <AlertCircle className="h-4 w-4 shrink-0" />
                                    {summary.resumeBulkUploadError}
                                </p>
                                {summary.pendingResumeBulkUploadIds && summary.pendingResumeBulkUploadIds.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => void handleRetryResumeBulkUpload()}
                                        className="mt-1 w-full rounded-lg border border-red-200 bg-white py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                                    >
                                        Retry bulk upload
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="mt-6 w-full rounded-lg bg-purple-600 py-2.5 text-sm font-semibold text-white hover:bg-purple-700"
                    >
                        Done
                    </button>
                </div>
            </div>
        );
    }

    const { currentIndex, perIndex } = reviewNav;
    const item = queue[currentIndex];
    const n = queue.length;

    const priorVerifiedLowerEmails: string[] = [];
    for (let j = 0; j < currentIndex; j++) {
        const s = perIndex[j];
        if (s && s !== 'skipped') {
            const e = s.form.primary_email.trim().toLowerCase();
            if (e) priorVerifiedLowerEmails.push(e);
        }
    }

    const getInitialFormForIndex = (idx: number): CreateCandidatePayload => {
        const row = perIndex[idx];
        if (row && row !== 'skipped') {
            return { ...row.form };
        }
        const q = queue[idx];
        if (!q) return buildCandidateForm();
        if (q.parseError && !q.autofill) {
            return buildCandidateForm();
        }
        return mergeAutofillResultIntoForm(q.autofill, q.parseError);
    };

    const parseInfoMessage =
        item?.parseError && !item?.autofill
            ? null
            : item?.autofill
              ? 'Resume parsed — review the suggested details before continuing.'
              : null;
    const parseErrBanner = item?.parseError ?? null;

    if (!item || n === 0) {
        return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
                <div className="rounded-2xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
                    <p className="text-sm text-gray-600">No files to import.</p>
                    <button type="button" onClick={onClose} className="mt-4 text-purple-600">
                        Close
                    </button>
                </div>
            </div>
        );
    }

    const currentRow = perIndex[currentIndex];
    const savedCandidateId =
        currentRow && currentRow !== 'skipped' && typeof currentRow.candidateId === 'number'
            ? currentRow.candidateId
            : null;

    const initialForm = getInitialFormForIndex(currentIndex);
    const bulkContext: AddCandidateBulkContext = {
        stepKey: `${currentIndex}-${item.id}`,
        indexLabel: `Candidate ${currentIndex + 1} of ${n}`,
        initialForm,
        fixedResumeFile: item.file,
        parseInfoMessage: parseInfoMessage,
        parseErrorBanner: parseErrBanner,
        showBack: currentIndex > 0,
        isLast: currentIndex === n - 1,
        priorVerifiedLowerEmails,
        savedCandidateId,
        bulkJobLink: {
            availableJobs: importJobs,
            sessionDefaults: {
                leadId: sessionLeadId === '' ? null : sessionLeadId,
                jobDescriptionId: sessionJobId === '' ? null : sessionJobId,
            },
        },
        onCancel: onClose,
        onBack: handleBulkBack,
        onSkip: handleBulkSkip,
        onSaveAndNext: handleSaveAndNext,
    };

    return (
        <>
            <div className="pointer-events-auto fixed inset-x-0 top-0 z-[70] border-b border-gray-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur-sm">
                <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    <p className="max-w-md text-xs text-gray-600">
                        <span className="font-semibold text-gray-800">Bulk import defaults</span>
                        &nbsp;— job link is created only when you save each candidate below, not during parsing.
                    </p>
                    <div className="min-w-0 w-full sm:max-w-none sm:flex-1 sm:basis-0">
                        <BulkJobLinkSelectors
                            compact
                            jobs={importJobs}
                            leadId={sessionLeadId}
                            jobDescriptionId={sessionJobId}
                            onLeadChange={setSessionLeadId}
                            onJobChange={setSessionJobId}
                        />
                    </div>
                </div>
                {importJobsError && <p className="mx-auto mt-2 max-w-6xl text-xs text-red-600">{importJobsError}</p>}
            </div>

            <AddCandidateModal
                onClose={onClose}
                onSuccess={() => {
                    /* bulk flow uses onSaveAndNext in bulkContext */
                }}
                bulkContext={bulkContext}
            />
        </>
    );
}
