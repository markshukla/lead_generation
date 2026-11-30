'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type TextareaHTMLAttributes } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkPlus, FileUp, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { Button } from '@/components/ui/Button';
import { getApiError } from '@/lib/apiUtils';
import {
    fetchJobScreeningDefaults,
    fetchJobScreeningOverview,
    saveInterviewQna,
    saveJobScreeningDefaults,
    type ScreeningDefaultQuestions,
} from '@/modules/jobs/services/screeningService';
import type {
    InterviewDetailPayload,
    JobScreeningQuestion,
    ScreeningOverviewRow,
} from '@/modules/jobs/types/jobScreening';
import {
    rowToScreeningWorksheet,
    screeningWorksheetHasContent,
    createClientQuestionId,
} from '@/modules/jobs/screeningWorksheetUtils';
import {
    ScreeningCandidatePicker,
    type ScreeningCandidateOption,
} from '@/modules/jobs/components/ScreeningCandidatePicker';
import { LoadScreeningQuestionsDialog } from '@/modules/jobs/components/LoadScreeningQuestionsDialog';
import { companiesService } from '@/modules/companies/services/companiesService';
import { companyMembersToCoordinatorOptions } from '@/modules/companies/coordinatorOptions';
import { getJobOwnerDisplay } from '@/modules/jobs/jobOwnerDisplay';

type Props = {
    open: boolean;
    jobId: number;
    jobTitle: string;
    companyName?: string | null;
    onClose: () => void;
    onActivityChanged?: () => void;
};

const INPUT_CLASS =
    'h-9 rounded-lg border border-gray-200 bg-white px-3 text-[13px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400/40';
/** Borderless input that fills a table cell: one line by default, grows with its content. */
const CELL_TEXTAREA_CLASS =
    'block min-h-[38px] w-full resize-none overflow-hidden border-0 bg-transparent px-3 py-2 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:bg-purple-50/30 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-purple-400/40';

/** The backend requires a round and a status on every interview record. */
const DEFAULT_ROUND = 'Recruiter';
/** Mirrors backend `InterviewRound`; any other name can be entered as a custom round. */
const DEFAULT_ROUNDS = ['Recruiter', 'HR', 'L1', 'L2', 'Manager', 'Final'];
const CUSTOM_ROUND_VALUE = '__custom__';
const CUSTOM_INTERVIEWER_VALUE = '__custom_interviewer__';
const DEFAULT_STATUS = 'scheduled';

/** Same rule the per-candidate panel uses to decide a worksheet exists. */
function hasScreeningContent(row: ScreeningOverviewRow): boolean {
    const detail = row.interview_detail;
    return Boolean(
        (row.interviews?.length ?? 0) > 0 ||
            detail?.id ||
            detail?.interview_round ||
            detail?.interview_status ||
            screeningWorksheetHasContent(rowToScreeningWorksheet(row.questions)),
    );
}

/** Newest "Updated" time from the shortlisted candidates page first; undated rows go last. */
function rowsByCandidateUpdated(rows: ScreeningOverviewRow[]): ScreeningOverviewRow[] {
    const time = (row: ScreeningOverviewRow) => Date.parse(row.candidate_updated_at ?? '') || 0;
    return [...rows].sort((a, b) => time(b) - time(a));
}

function displayValue(value: string | null | undefined): string {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return trimmed || '—';
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter((element) => !element.hasAttribute('disabled') && element.offsetParent !== null);
}

/** Mounted only while open, so the candidate picker starts fresh each time. */
export function JobScreeningOverviewModal(props: Props) {
    if (!props.open) return null;
    return <JobScreeningOverviewModalInner {...props} />;
}

function JobScreeningOverviewModalInner({
    jobId,
    jobTitle,
    companyName,
    onClose,
    onActivityChanged,
}: Props) {
    const titleId = useId();
    const dialogRef = useRef<HTMLDivElement>(null);
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
    // Round picked before choosing a candidate; empty means "open on the newest saved round".
    const [presetRound, setPresetRound] = useState('');
    // What was entered before choosing a candidate, handed to the first candidate chosen.
    const blankFormRef = useRef<CarriedForm | null>(null);
    const [carried, setCarried] = useState<CarriedForm | null>(null);
    const queryClient = useQueryClient();

    const overviewQuery = useQuery({
        queryKey: ['jobScreeningOverview', jobId],
        enabled: Number.isFinite(jobId) && jobId > 0,
        staleTime: 60_000,
        // Edits on the shortlisted candidates page change the order, so reload on every open.
        refetchOnMount: 'always',
        queryFn: async ({ signal }) => fetchJobScreeningOverview(jobId, signal),
    });

    // Saved default questions for this job, per round; a failed load just means no defaults.
    const defaultsQuery = useQuery({
        queryKey: ['jobScreeningDefaults', jobId],
        enabled: Number.isFinite(jobId) && jobId > 0,
        staleTime: 60_000,
        retry: false,
        queryFn: async ({ signal }) => fetchJobScreeningDefaults(jobId, signal),
    });
    const defaults = useMemo<ScreeningDefaultQuestions>(() => defaultsQuery.data ?? {}, [defaultsQuery.data]);

    // Team members offered in the Name dropdown; a failed load just leaves free-text entry.
    const membersQuery = useQuery({
        queryKey: ['companyMembers', 'screeningInterviewers'],
        staleTime: 5 * 60_000,
        retry: false,
        queryFn: async ({ signal }) => companyMembersToCoordinatorOptions(await companiesService.getMembers({ signal })),
    });
    const interviewerOptions = useMemo(() => {
        const names = (membersQuery.data ?? []).map(
            (user) => getJobOwnerDisplay(user).name || user.email || `User #${user.id}`,
        );
        return [...new Set(names.map((name) => name.trim()).filter(Boolean))];
    }, [membersQuery.data]);

    const handleDefaultsSaved = useCallback(
        (round: string, questions: string[]) => {
            queryClient.setQueryData<ScreeningDefaultQuestions>(['jobScreeningDefaults', jobId], (prev) => ({
                ...(prev ?? {}),
                [round]: questions,
            }));
        },
        [jobId, queryClient],
    );

    const rows = useMemo(() => rowsByCandidateUpdated(overviewQuery.data ?? []), [overviewQuery.data]);

    const candidateOptions = useMemo<ScreeningCandidateOption[]>(
        () =>
            rows.map((row) => ({
                id: row.candidate_id,
                name: row.candidate_name,
                email: row.candidate_email,
                screened: hasScreeningContent(row),
            })),
        [rows],
    );

    // The default rounds plus every custom round saved on this job, shared by all its candidates.
    const jobRoundOptions = useMemo(
        () =>
            withRoundNames([
                ...rows.flatMap((row) => savedRounds(row).map((item) => item.interview_round)),
                ...Object.keys(defaults),
            ]),
        [defaults, rows],
    );

    const handleBlankFormChange = useCallback((form: CarriedForm) => {
        blankFormRef.current = form;
    }, []);

    const handleSelectCandidate = useCallback(
        (id: number | null) => {
            const entered = selectedCandidateId === null && id !== null ? blankFormRef.current : null;
            setCarried(entered);
            if (id === null) {
                blankFormRef.current = null;
                setPresetRound('');
            } else if (entered) {
                setPresetRound(entered.round !== DEFAULT_ROUND ? entered.round : '');
            }
            setSelectedCandidateId(id);
        },
        [selectedCandidateId],
    );

    /** Once a round is preset, it follows the round chosen in the form to the next candidate. */
    const handleFormRoundChange = useCallback(
        (round: string) => {
            if (presetRound && round) setPresetRound(round);
        },
        [presetRound],
    );

    const selectedRow = useMemo(
        () => rows.find((row) => row.candidate_id === selectedCandidateId) ?? null,
        [rows, selectedCandidateId],
    );

    const handleSaved = useCallback(
        (savedRow: ScreeningOverviewRow) => {
            queryClient.setQueryData<ScreeningOverviewRow[]>(['jobScreeningOverview', jobId], (prev) =>
                Array.isArray(prev)
                    ? prev.map((row) => (row.candidate_id === savedRow.candidate_id ? savedRow : row))
                    : prev,
            );
        },
        [jobId, queryClient],
    );

    useEffect(() => {
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 0);

        return () => {
            window.clearTimeout(focusTimer);
            previousFocusRef.current?.focus?.();
        };
    }, []);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                // An open dropdown inside the dialog handles Escape itself.
                const target = event.target instanceof Element ? event.target : null;
                if (target?.closest('[data-escape-local="true"]')) return;
                event.preventDefault();
                event.stopPropagation();
                onClose();
                return;
            }

            if (event.key !== 'Tab' || !dialogRef.current) return;

            const focusable = getFocusableElements(dialogRef.current);
            if (focusable.length === 0) return;

            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;

            if (event.shiftKey) {
                if (active === first || !dialogRef.current.contains(active)) {
                    event.preventDefault();
                    last.focus();
                }
                return;
            }

            if (active === last) {
                event.preventDefault();
                first.focus();
            }
        };

        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [onClose]);

    const loadError = overviewQuery.isError
        ? getApiError(overviewQuery.error) || 'Failed to load screening overview.'
        : '';

    return (
        <ModalBackdrop onClose={onClose} className="z-[80]">
            <div
                ref={dialogRef}
                className="flex max-h-[88vh] w-[92vw] max-w-[900px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
            >
                <div className="flex shrink-0 items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
                    <div className="min-w-0">
                        <p className="text-xs font-bold uppercase tracking-[0.16em] text-purple-700">
                            Screening
                        </p>
                        <h2 id={titleId} className="mt-1 truncate text-xl font-semibold text-gray-900">
                            {jobTitle}
                        </h2>
                        <p className="mt-1 truncate text-xs text-gray-500">{displayValue(companyName)}</p>
                    </div>
                    <button
                        ref={closeButtonRef}
                        type="button"
                        onClick={onClose}
                        className="shrink-0 rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                        aria-label="Close screening overview"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
                    {overviewQuery.isLoading ? (
                        <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            Loading candidates…
                        </div>
                    ) : loadError ? (
                        <div className="rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                            {loadError}
                        </div>
                    ) : (
                        <div className="space-y-5">
                            <div className="max-w-md">
                                <ScreeningCandidatePicker
                                    label="Candidate"
                                    options={candidateOptions}
                                    selectedId={selectedCandidateId}
                                    onChange={handleSelectCandidate}
                                />
                                {rows.length === 0 ? (
                                    <p className="mt-1.5 text-xs text-gray-500">
                                        No shortlisted candidates yet. You can still prepare the default questions.
                                    </p>
                                ) : null}
                            </div>

                            {defaultsQuery.isLoading ? (
                                <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                    Loading screening questions…
                                </div>
                            ) : (
                                <CandidateScreeningForm
                                    key={selectedRow?.candidate_id ?? 'none'}
                                    row={selectedRow ?? NO_CANDIDATE_ROW}
                                    hasCandidate={selectedRow !== null}
                                    carried={selectedRow ? carried : null}
                                    onBlankFormChange={handleBlankFormChange}
                                    jobId={jobId}
                                    defaults={defaults}
                                    interviewerOptions={interviewerOptions}
                                    defaultsUnavailable={defaultsQuery.isError}
                                    jobRounds={jobRoundOptions}
                                    initialRound={selectedRow ? (carried?.edited && carried.round) || presetRound : ''}
                                    onRoundChange={selectedRow ? handleFormRoundChange : undefined}
                                    onSaved={handleSaved}
                                    onDefaultsSaved={handleDefaultsSaved}
                                    onActivityChanged={onActivityChanged}
                                />
                            )}
                        </div>
                    )}
                </div>

                <div className="flex shrink-0 items-center justify-end border-t border-gray-100 px-5 py-3">
                    <Button type="button" variant="outline" onClick={onClose} className="min-w-[96px]">
                        Close
                    </Button>
                </div>
            </div>
        </ModalBackdrop>
    );
}

/** The default rounds followed by any other distinct round names. */
function withRoundNames(names: string[]): string[] {
    return [...new Set([...DEFAULT_ROUNDS, ...names.map((name) => name.trim()).filter(Boolean)])];
}

type RoundSelectProps = {
    round: string;
    /** True while the user is typing a custom round name. */
    isCustom: boolean;
    options: string[];
    onSelect: (round: string, isCustom: boolean) => void;
    onCustomNameChange: (name: string) => void;
};

/** Round dropdown with a text box for a custom round name. */
function RoundSelect({ round, isCustom, options, onSelect, onCustomNameChange }: RoundSelectProps) {
    const roundId = useId();

    return (
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
            <label className="shrink-0 text-[13px] font-semibold text-gray-700" htmlFor={roundId}>
                Round
            </label>
            <select
                id={roundId}
                value={isCustom ? CUSTOM_ROUND_VALUE : round}
                onChange={(event) => {
                    const value = event.target.value;
                    if (value === CUSTOM_ROUND_VALUE) onSelect('', true);
                    else onSelect(value, false);
                }}
                className={`${INPUT_CLASS} w-44`}
            >
                {options.map((option) => (
                    <option key={option} value={option}>
                        {option}
                    </option>
                ))}
                <option value={CUSTOM_ROUND_VALUE}>+ Add custom round…</option>
            </select>
            {isCustom ? (
                <input
                    type="text"
                    aria-label="Custom round"
                    value={round}
                    maxLength={50}
                    autoFocus
                    placeholder="Enter round name"
                    onChange={(event) => onCustomNameChange(event.target.value)}
                    className={`${INPUT_CLASS} w-44`}
                />
            ) : null}
        </div>
    );
}

/** Stands in for the row while no candidate is selected. */
const NO_CANDIDATE_ROW: ScreeningOverviewRow = {
    candidate_id: 0,
    candidate_name: '',
    candidate_email: null,
    interview_detail: null,
    questions: [],
    interviews: [],
};

/** Form contents entered before a candidate was selected. */
type CarriedForm = {
    round: string;
    interviewer: string;
    drafts: QnaDraft[];
    /** True when the questions differ from the round's defaults or an answer was typed. */
    edited: boolean;
};

/** The candidate's own questions for the round, plus anything entered before they were selected. */
function mergeCarriedDrafts(
    row: ScreeningOverviewRow,
    round: string,
    own: QnaDraft[],
    carried: CarriedForm | null,
    defaults: ScreeningDefaultQuestions,
): QnaDraft[] {
    if (!carried?.edited) return own;
    if (!findSavedRound(row, round)) return carried.drafts;
    // Saved answers win; only newly entered questions and answers are added below them.
    const known = new Set([...own.map((d) => d.question.trim()), ...(defaults[round.trim()] ?? [])]);
    const extra = carried.drafts.filter(
        (d) => d.answer.trim() || (d.question.trim() && !known.has(d.question.trim())),
    );
    return [...own, ...extra];
}

type CandidateScreeningFormProps = {
    row: ScreeningOverviewRow;
    /** False before a candidate is selected: questions can be prepared but not saved to anyone. */
    hasCandidate: boolean;
    /** Contents entered before this candidate was selected, if any. */
    carried: CarriedForm | null;
    /** Reports the form contents while no candidate is selected. */
    onBlankFormChange: (form: CarriedForm) => void;
    jobId: number;
    /** Saved default questions for this job, keyed by round. */
    defaults: ScreeningDefaultQuestions;
    /** True when the saved defaults could not be loaded (e.g. the API is unavailable). */
    defaultsUnavailable?: boolean;
    /** Team member names offered in the Name dropdown. */
    interviewerOptions?: string[];
    /** Round names used on this job, whichever candidate they were added for. */
    jobRounds: string[];
    /** Round to open on; empty opens the newest saved round. */
    initialRound?: string;
    onRoundChange?: (round: string) => void;
    onSaved: (row: ScreeningOverviewRow) => void;
    onDefaultsSaved: (round: string, questions: string[]) => void;
    onActivityChanged?: () => void;
};

/** One editable question/answer pair; `id` is the saved row id or a client id. */
type QnaDraft = {
    id: number | string;
    question: string;
    answer: string;
};

function emptyDraft(): QnaDraft {
    return { id: createClientQuestionId(), question: '', answer: '' };
}

function toDrafts(questions: JobScreeningQuestion[]): QnaDraft[] {
    if (questions.length === 0) return [emptyDraft()];
    return questions.map((q) => ({ id: q.id, question: q.question ?? '', answer: q.answer ?? '' }));
}

/** A table pre-filled with the given questions and empty answers. */
function defaultDrafts(questions: string[] | undefined): QnaDraft[] {
    if (!questions || questions.length === 0) return [emptyDraft()];
    return questions.map((question) => ({ ...emptyDraft(), question }));
}

function questionTexts(drafts: QnaDraft[]): string[] {
    return drafts.map((d) => d.question.trim()).filter(Boolean);
}

function sameQuestions(a: string[], b: string[]): boolean {
    return a.length === b.length && a.every((q, i) => q === b[i]);
}

/**
 * Every saved round for the candidate, newest first. Older overview payloads only carry the
 * newest round (`interview_detail` + `questions`), so fall back to that.
 */
function savedRounds(row: ScreeningOverviewRow): InterviewDetailPayload[] {
    if (row.interviews) return row.interviews;
    if (!row.interview_detail) return [];
    return [
        {
            ...row.interview_detail,
            candidate_answer: row.questions.length > 0 ? row.questions : row.interview_detail.candidate_answer,
        },
    ];
}

function findSavedRound(row: ScreeningOverviewRow, round: string): InterviewDetailPayload | undefined {
    const name = round.trim();
    return name ? savedRounds(row).find((item) => item.interview_round.trim() === name) : undefined;
}

/** Total Score is stored once, as the rating on the first question that has one. */
function savedRating(questions: JobScreeningQuestion[]): number | null {
    return questions.find((q) => q.rating != null)?.rating ?? null;
}

/** What the form shows for a round: its saved answers, or the round's default questions. */
function formStateForRound(
    row: ScreeningOverviewRow,
    round: string,
    defaults: ScreeningDefaultQuestions,
): { drafts: QnaDraft[]; totalScore: string; interviewer: string | null } {
    const saved = findSavedRound(row, round);
    if (saved) {
        const rating = savedRating(saved.candidate_answer);
        return {
            drafts: toDrafts(saved.candidate_answer),
            totalScore: rating != null ? String(rating) : '',
            interviewer: saved.interviewer_name?.trim() ?? '',
        };
    }
    // `null`: nothing saved for this round, so the caller keeps whatever name is chosen.
    return { drafts: defaultDrafts(defaults[round.trim()]), totalScore: '', interviewer: null };
}

/** Comparable snapshot of the form, used to tell whether the user has changed anything. */
function formSnapshot(drafts: QnaDraft[], totalScore: string): string {
    return JSON.stringify([totalScore.trim(), drafts.map((d) => [d.question.trim(), d.answer.trim()])]);
}

function isHalfPoint(value: number): boolean {
    return Number.isFinite(value) && Number.isInteger(value * 2);
}

function formatScore(score: number): string {
    return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

/** Keyed on candidate id by the caller, so each candidate gets its own fresh draft. */
function CandidateScreeningForm({
    row,
    hasCandidate,
    carried,
    onBlankFormChange,
    jobId,
    defaults,
    defaultsUnavailable = false,
    interviewerOptions = [],
    jobRounds,
    initialRound = '',
    onRoundChange,
    onSaved,
    onDefaultsSaved,
    onActivityChanged,
}: CandidateScreeningFormProps) {
    const totalScoreId = useId();
    const interviewerId = useId();
    const qnaTableId = useId();

    // Open on the preset round, else the newest saved round, else the default round.
    const [openingRound] = useState(
        () => initialRound || row.interview_detail?.interview_round?.trim() || DEFAULT_ROUND,
    );
    const [round, setRound] = useState(openingRound);
    const [customRound, setCustomRound] = useState(false);
    const [initialForm] = useState(() => formStateForRound(row, openingRound, defaults));
    const [drafts, setDrafts] = useState<QnaDraft[]>(() =>
        mergeCarriedDrafts(row, openingRound, initialForm.drafts, carried, defaults),
    );
    const [totalScore, setTotalScore] = useState(initialForm.totalScore);
    const [interviewer, setInterviewer] = useState(initialForm.interviewer || carried?.interviewer || '');
    const [customInterviewer, setCustomInterviewer] = useState(false);
    // The form as last loaded or saved; differing from it means there are unsaved edits.
    const [baseline, setBaseline] = useState(() => formSnapshot(initialForm.drafts, initialForm.totalScore));

    const rounds = savedRounds(row);
    const nameOptions = useMemo(() => {
        const options = [...interviewerOptions];
        for (const name of [interviewer, ...rounds.map((item) => item.interviewer_name ?? '')]) {
            const trimmed = name.trim();
            if (trimmed && !customInterviewer && !options.includes(trimmed)) options.push(trimmed);
        }
        return options;
    }, [customInterviewer, interviewer, interviewerOptions, rounds]);
    const savedForRound = findSavedRound(row, round);
    const savedWorksheet = useMemo(
        () => rowToScreeningWorksheet(savedForRound?.candidate_answer ?? []),
        [savedForRound],
    );
    const roundOptions = useMemo(
        () => withRoundNames([...jobRounds, openingRound]),
        [jobRounds, openingRound],
    );
    const [saving, setSaving] = useState(false);
    const [savingDefaults, setSavingDefaults] = useState(false);
    const [error, setError] = useState('');
    const [savedMessage, setSavedMessage] = useState('');
    const [defaultsMessage, setDefaultsMessage] = useState('');

    const roundName = round.trim();
    const currentQuestions = questionTexts(drafts);
    const roundDefaults = defaults[roundName] ?? [];
    const defaultsUpToDate = sameQuestions(currentQuestions, roundDefaults);

    useEffect(() => {
        if (hasCandidate) return;
        onBlankFormChange({
            round: roundName,
            interviewer: interviewer.trim(),
            drafts,
            edited: !defaultsUpToDate || drafts.some((d) => d.answer.trim() !== ''),
        });
    }, [defaultsUpToDate, drafts, hasCandidate, interviewer, onBlankFormChange, roundName]);

    const clearStatus = useCallback(() => {
        setError('');
        setSavedMessage('');
        setDefaultsMessage('');
    }, []);

    /**
     * Switches round and loads what was saved for it (or its default questions). Unsaved edits
     * are kept when the new round has nothing saved, so a wrongly picked round loses no typing.
     */
    const changeRound = useCallback(
        (nextRound: string, isCustom: boolean) => {
            const pristine = formSnapshot(drafts, totalScore) === baseline;
            setCustomRound(isCustom);
            setRound(nextRound);
            onRoundChange?.(nextRound);
            if (pristine || findSavedRound(row, nextRound)) {
                const next = formStateForRound(row, nextRound, defaults);
                setDrafts(next.drafts);
                setTotalScore(next.totalScore);
                if (next.interviewer !== null) {
                    setInterviewer(next.interviewer);
                    setCustomInterviewer(false);
                }
                setBaseline(formSnapshot(next.drafts, next.totalScore));
            }
            clearStatus();
        },
        [baseline, clearStatus, defaults, drafts, onRoundChange, row, totalScore],
    );

    const [showLoadQuestions, setShowLoadQuestions] = useState(false);

    /** Adds loaded questions below the current ones; blank rows are dropped and repeats skipped. */
    const handleLoadQuestions = useCallback(
        (questions: string[]) => {
            const existing = new Set(drafts.map((d) => d.question.trim().toLowerCase()).filter(Boolean));
            const toAdd = questions.filter((q) => !existing.has(q.toLowerCase()));
            const kept = drafts.filter((d) => d.question.trim() || d.answer.trim());
            const next = [...kept, ...toAdd.map((question) => ({ ...emptyDraft(), question }))];
            setDrafts(next.length > 0 ? next : [emptyDraft()]);
            setShowLoadQuestions(false);
            clearStatus();
            const skipped = questions.length - toAdd.length;
            setDefaultsMessage(
                `Added ${toAdd.length} question${toAdd.length === 1 ? '' : 's'}` +
                    (skipped > 0 ? ` (${skipped} already in the table)` : '') +
                    '.',
            );
        },
        [clearStatus, drafts],
    );

    const handleSaveDefaults = useCallback(async () => {
        if (savingDefaults) return;
        clearStatus();
        if (!roundName) {
            setError('Choose a round before saving default questions.');
            return;
        }
        if (currentQuestions.length === 0) {
            setError('Add at least one question to save as default questions.');
            return;
        }
        setSavingDefaults(true);
        try {
            const saved = await saveJobScreeningDefaults(jobId, roundName, currentQuestions);
            onDefaultsSaved(roundName, saved);
            setDefaultsMessage(
                `Saved ${saved.length} default question${saved.length === 1 ? '' : 's'} for the ${roundName} round.`,
            );
        } catch (err) {
            setError(getApiError(err) || 'Failed to save default questions.');
        } finally {
            setSavingDefaults(false);
        }
    }, [clearStatus, currentQuestions, jobId, onDefaultsSaved, roundName, savingDefaults]);

    const updateDraft = useCallback(
        (id: QnaDraft['id'], patch: Partial<Omit<QnaDraft, 'id'>>) => {
            setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
            clearStatus();
        },
        [clearStatus],
    );

    const addDraft = useCallback(() => {
        setDrafts((prev) => [...prev, emptyDraft()]);
        clearStatus();
    }, [clearStatus]);

    const removeDraft = useCallback(
        (id: QnaDraft['id']) => {
            setDrafts((prev) => {
                const next = prev.filter((d) => d.id !== id);
                return next.length > 0 ? next : [emptyDraft()];
            });
            clearStatus();
        },
        [clearStatus],
    );

    const handleSave = useCallback(async () => {
        if (saving) return;
        setError('');
        setSavedMessage('');
        if (!hasCandidate) {
            setError('Select a candidate before saving.');
            return;
        }

        const trimmedScore = totalScore.trim();
        let rating: number | null = null;
        if (trimmedScore !== '') {
            const parsed = Number(trimmedScore);
            if (!isHalfPoint(parsed)) {
                setError('Total Score must be a whole or half number (e.g. 7 or 7.5).');
                return;
            }
            rating = parsed;
        }

        // Fully blank rows are ignored; the API rejects an answer without a question.
        const filled = drafts
            .map((d) => ({ ...d, question: d.question.trim(), answer: d.answer.trim() }))
            .filter((d) => d.question || d.answer);
        const missingIndex = filled.findIndex((d) => !d.question);
        if (missingIndex !== -1) {
            setError(`Question ${missingIndex + 1} needs a question before saving.`);
            return;
        }
        const trimmedRound = round.trim();
        if (customRound && !trimmedRound) {
            setError('Enter a name for the custom round.');
            return;
        }
        if (filled.length === 0 && rating != null) {
            setError('Add at least one screening question before saving.');
            return;
        }

        // Keep per-question remarks/stage the form does not expose (rows may come from any round).
        const existingById = new Map(
            savedRounds(row).flatMap((item) => item.candidate_answer.map((q) => [q.id, q] as const)),
        );
        const questions: JobScreeningQuestion[] = filled.map((d, index) => {
            const existing = existingById.get(d.id);
            return {
                id: d.id,
                question: d.question,
                answer: d.answer,
                // Total Score is stored once, on the first question.
                rating: index === 0 ? rating : null,
                remarks: existing?.remarks ?? (index === 0 ? savedWorksheet.remarks : ''),
                stage: existing?.stage ?? savedWorksheet.stage,
            };
        });

        setSaving(true);
        try {
            // Each round has its own record: update this round's, or create one for a new round.
            const saved = await saveInterviewQna({
                id: savedForRound?.id ?? null,
                candidate: row.candidate_id,
                job: jobId,
                interview_round: trimmedRound || DEFAULT_ROUND,
                interview_status: savedForRound?.interview_status || DEFAULT_STATUS,
                interviewer_name: interviewer.trim(),
                candidate_answer: questions,
            });

            const savedRoundName = (saved.interview_round || trimmedRound || DEFAULT_ROUND).trim();
            const otherRounds = savedRounds(row).filter(
                (item) => item.id !== saved.id && item.interview_round.trim() !== savedRoundName,
            );
            onSaved({
                ...row,
                candidate_status: saved.candidate_status ?? row.candidate_status,
                interview_detail: saved,
                questions: saved.candidate_answer,
                interviews: [saved, ...otherRounds],
            });
            const nextDrafts = toDrafts(saved.candidate_answer);
            const nextRating = savedRating(saved.candidate_answer);
            const nextScore = nextRating != null ? String(nextRating) : '';
            setDrafts(nextDrafts);
            setTotalScore(nextScore);
            setInterviewer(saved.interviewer_name?.trim() ?? interviewer.trim());
            setCustomInterviewer(false);
            setBaseline(formSnapshot(nextDrafts, nextScore));
            setRound(savedRoundName);
            setCustomRound(false);
            setSavedMessage('Screening saved.');
            onActivityChanged?.();
        } catch (err) {
            setError(getApiError(err) || 'Failed to save screening.');
        } finally {
            setSaving(false);
        }
    }, [
        customRound,
        drafts,
        hasCandidate,
        interviewer,
        jobId,
        onActivityChanged,
        onSaved,
        round,
        row,
        savedForRound,
        savedWorksheet,
        saving,
        totalScore,
    ]);

    return (
        <div className="space-y-4">
            {hasCandidate ? (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-purple-100 bg-purple-50/40 px-4 py-3">
                    <span className="text-sm font-semibold text-gray-900">{row.candidate_name}</span>
                    <span className="text-xs text-gray-600">
                        Phone: <span className="font-medium text-gray-900">{displayValue(row.candidate_phone)}</span>
                    </span>
                    <span className="text-xs text-gray-600">
                        Email: <span className="break-all font-medium text-gray-900">{displayValue(row.candidate_email)}</span>
                    </span>
                </div>
            ) : null}

            {/* Row 1: Round and Name, each label followed by its dropdown and optional text box.
                Row 2: Total Score, centred. */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                    <RoundSelect
                        round={round}
                        isCustom={customRound}
                        options={roundOptions}
                        onSelect={changeRound}
                        onCustomNameChange={(name) => {
                            setRound(name);
                            clearStatus();
                        }}
                    />
                    <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
                        <label className="shrink-0 text-[13px] font-semibold text-gray-700" htmlFor={interviewerId}>
                            Name
                        </label>
                        <select
                            id={interviewerId}
                            value={customInterviewer ? CUSTOM_INTERVIEWER_VALUE : interviewer}
                            onChange={(event) => {
                                const value = event.target.value;
                                if (value === CUSTOM_INTERVIEWER_VALUE) {
                                    setCustomInterviewer(true);
                                    setInterviewer('');
                                } else {
                                    setCustomInterviewer(false);
                                    setInterviewer(value);
                                }
                                clearStatus();
                            }}
                            className={`${INPUT_CLASS} w-44`}
                        >
                            <option value="">— Select name —</option>
                            {nameOptions.map((name) => (
                                <option key={name} value={name}>
                                    {name}
                                </option>
                            ))}
                            <option value={CUSTOM_INTERVIEWER_VALUE}>+ Enter name…</option>
                        </select>
                        {customInterviewer ? (
                            <input
                                type="text"
                                aria-label="Custom name"
                                value={interviewer}
                                maxLength={150}
                                autoFocus
                                placeholder="Enter name"
                                onChange={(event) => {
                                    setInterviewer(event.target.value);
                                    clearStatus();
                                }}
                                className={`${INPUT_CLASS} w-44`}
                            />
                        ) : null}
                    </div>
                </div>
                {hasCandidate ? (
                    <div className="flex items-center justify-center gap-3">
                        <label className="shrink-0 text-[13px] font-semibold text-gray-700" htmlFor={totalScoreId}>
                            Total Score
                        </label>
                        <input
                            id={totalScoreId}
                            type="number"
                            step={0.5}
                            inputMode="decimal"
                            value={totalScore}
                            placeholder="—"
                            onChange={(event) => {
                                setTotalScore(event.target.value);
                                clearStatus();
                            }}
                            className={`${INPUT_CLASS} w-28`}
                        />
                    </div>
                ) : null}
            </div>

            <div className="space-y-2">
                <h3 id={qnaTableId} className="text-[13px] font-semibold text-gray-700">
                    Screening Questions
                </h3>
                <div className="overflow-x-auto rounded-xl border border-gray-200">
                    <table aria-labelledby={qnaTableId} className="w-full table-fixed border-collapse text-[13px]">
                        <colgroup>
                            <col className="w-10" />
                            <col />
                            <col />
                            <col className="w-11" />
                        </colgroup>
                        <thead className="bg-gray-50 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                            <tr>
                                <th scope="col" className="px-2 py-2 text-center">
                                    #
                                </th>
                                <th scope="col" className="border-l border-gray-200 px-3 py-2">
                                    Question
                                </th>
                                <th scope="col" className="border-l border-gray-200 px-3 py-2">
                                    Answer
                                </th>
                                <th scope="col" className="px-2 py-2">
                                    <span className="sr-only">Actions</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {drafts.map((draft, index) => (
                                <tr key={draft.id} className="border-t border-gray-200 align-top">
                                    <td className="px-2 py-2 text-center text-[12px] font-medium text-gray-500">
                                        {index + 1}
                                    </td>
                                    <td className="border-l border-gray-200 p-0">
                                        <AutoGrowTextarea
                                            aria-label={`Question ${index + 1}`}
                                            value={draft.question}
                                            rows={1}
                                            spellCheck
                                            placeholder="Enter the screening question…"
                                            onChange={(event) => updateDraft(draft.id, { question: event.target.value })}
                                            className={CELL_TEXTAREA_CLASS}
                                        />
                                    </td>
                                    <td className="border-l border-gray-200 p-0">
                                        <AutoGrowTextarea
                                            aria-label={`Answer ${index + 1}`}
                                            value={draft.answer}
                                            rows={1}
                                            spellCheck
                                            placeholder="Candidate's answer…"
                                            onChange={(event) => updateDraft(draft.id, { answer: event.target.value })}
                                            className={CELL_TEXTAREA_CLASS}
                                        />
                                    </td>
                                    <td className="px-1 py-1 text-center">
                                        <button
                                            type="button"
                                            onClick={() => removeDraft(draft.id)}
                                            className="rounded-md p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600"
                                            aria-label={`Remove question ${index + 1}`}
                                        >
                                            <Trash2 className="h-4 w-4" aria-hidden />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {/* Add question on the left, the two question-list buttons centred, status on the right. */}
                <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                    <div>
                        <Button type="button" variant="outline" onClick={addDraft} className="gap-2">
                            <Plus className="h-4 w-4" aria-hidden />
                            Add question
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button
                            type="button"
                            onClick={() => void handleSaveDefaults()}
                            disabled={savingDefaults || currentQuestions.length === 0 || defaultsUpToDate}
                            title="Save these questions (without answers) as the defaults for this job and round"
                            className="gap-2"
                        >
                            {savingDefaults ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                                <BookmarkPlus className="h-4 w-4" aria-hidden />
                            )}
                            Save as default questions
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setShowLoadQuestions(true)}
                            title="Add questions from a file or pasted text"
                            className="gap-2"
                        >
                            <FileUp className="h-4 w-4" aria-hidden />
                            Load questions
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-3 text-right">
                        {defaultsMessage ? (
                            <span className="text-[12px] font-medium text-emerald-700" role="status">
                                {defaultsMessage}
                            </span>
                        ) : defaultsUnavailable ? (
                            <span className="text-[12px] font-medium text-amber-700">
                                Couldn&apos;t load saved default questions
                            </span>
                        ) : roundName ? (
                            <span className="text-[12px] text-gray-500">
                                {roundDefaults.length > 0
                                    ? `${roundDefaults.length} default question${roundDefaults.length === 1 ? '' : 's'} saved for ${roundName}`
                                    : `No default questions saved for ${roundName}`}
                            </span>
                        ) : null}
                    </div>
                </div>
            </div>

            <LoadScreeningQuestionsDialog
                open={showLoadQuestions}
                onClose={() => setShowLoadQuestions(false)}
                onLoad={handleLoadQuestions}
            />

            {error ? (
                <p className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700" role="alert">
                    {error}
                </p>
            ) : null}

            <div className="flex items-center justify-end gap-3">
                {savedMessage ? (
                    <span className="text-[12px] font-medium text-emerald-700">{savedMessage}</span>
                ) : null}
                <Button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="min-w-[120px] gap-2"
                >
                    {saving ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                        <Save className="h-4 w-4" aria-hidden />
                    )}
                    {saving ? 'Saving…' : 'Save'}
                </Button>
            </div>

            {hasCandidate ? (
                <ScreeningSummary
                    round={round.trim()}
                    rounds={rounds}
                    onSelectRound={(name) => changeRound(name, false)}
                />
            ) : null}
        </div>
    );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "19 Nov 2026, 3:45 PM" in local time; empty when the timestamp is missing or invalid. */
function formatSavedDate(value: string | null | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const time = `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${time}`;
}

/** Oldest first, so the rounds read in the order they happened; undated rounds go last. */
function roundsInDateOrder(rounds: InterviewDetailPayload[]): InterviewDetailPayload[] {
    const time = (item: InterviewDetailPayload) => {
        const t = item.updated_at ? new Date(item.updated_at).getTime() : NaN;
        return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
    };
    return [...rounds].sort((a, b) => time(a) - time(b));
}

type ScreeningSummaryProps = {
    /** The round selected in the form. */
    round: string;
    /** Every saved round for the candidate. */
    rounds: InterviewDetailPayload[];
    onSelectRound: (round: string) => void;
};

/** Every saved round one after the other, each with its score, date and answers. */
function ScreeningSummary({ round, rounds, onSelectRound }: ScreeningSummaryProps) {
    const ordered = roundsInDateOrder(rounds);
    const selectedSaved = ordered.some((item) => item.interview_round.trim() === round);

    return (
        <section aria-label="Screening summary" className="rounded-xl border border-purple-100 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-100 bg-purple-50/40 px-4 py-2.5">
                <h3 className="text-sm font-semibold text-gray-900">Summary</h3>
                <span className="text-[12px] text-gray-600">
                    Rounds: <span className="font-semibold text-gray-900">{ordered.length}</span>
                </span>
            </div>
            {ordered.length === 0 ? (
                <p className="px-4 py-4 text-[13px] text-gray-500">No screening saved yet.</p>
            ) : (
                <div className="space-y-3 p-3">
                    {round && !selectedSaved ? (
                        <p className="text-[12px] text-gray-500">Nothing saved for the {round} round yet.</p>
                    ) : null}
                    {ordered.map((item) => {
                        const name = item.interview_round.trim();
                        const isSelected = name === round;
                        const score = savedRating(item.candidate_answer);
                        const date = formatSavedDate(item.updated_at);
                        const interviewerName = item.interviewer_name?.trim() ?? '';
                        const questions = item.candidate_answer.filter((q) => q.question?.trim() || q.answer?.trim());
                        return (
                            <article
                                key={item.id ?? name}
                                aria-label={`${name} round`}
                                className={`overflow-hidden rounded-lg border ${
                                    isSelected ? 'border-purple-300 ring-1 ring-purple-200' : 'border-gray-200'
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => onSelectRound(name)}
                                    aria-label={`Show ${name} round`}
                                    aria-current={isSelected ? 'true' : undefined}
                                    className={`flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3.5 py-2 text-left text-[12px] transition ${
                                        isSelected ? 'bg-purple-50' : 'bg-gray-50 hover:bg-purple-50/60'
                                    }`}
                                >
                                    <span className="text-gray-600">
                                        Round: <span className="font-semibold text-gray-900">{name}</span>
                                    </span>
                                    <span className="font-semibold text-red-600">
                                        Total Score: {score != null ? formatScore(score) : '—'}
                                    </span>
                                    {interviewerName ? (
                                        <span className="text-gray-600">
                                            Name: <span className="font-semibold text-gray-900">{interviewerName}</span>
                                        </span>
                                    ) : null}
                                    {date ? <span className="text-gray-500">{date}</span> : null}
                                </button>
                                {questions.length === 0 ? (
                                    <p className="px-3.5 py-2.5 text-[13px] italic text-gray-400">No answers recorded</p>
                                ) : (
                                    <ul className="space-y-1.5 px-3.5 py-2.5 text-[13px] leading-[1.55]">
                                        {questions.map((q) => (
                                            <li key={q.id} className="whitespace-pre-wrap break-words">
                                                <span className="font-semibold text-gray-900">{q.question.trim()}</span>
                                                <span className="text-gray-400"> : </span>
                                                {q.answer?.trim() ? (
                                                    <span className="text-gray-700">{q.answer.trim()}</span>
                                                ) : (
                                                    <span className="italic text-gray-400">No answer recorded</span>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}
        </section>
    );
}

/** Textarea that starts at its `rows` height and grows to fit its content (no inner scrollbar). */
function AutoGrowTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
    const ref = useRef<HTMLTextAreaElement>(null);

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        element.style.height = 'auto';
        element.style.height = `${element.scrollHeight}px`;
    }, [props.value]);

    return <textarea ref={ref} {...props} />;
}
