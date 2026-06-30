'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Loader2, ChevronDown, ChevronLeft, ChevronRight, Plus, Share2, Trash2, Check, FileText, FileEdit, Info, UserMinus, Mail, Send } from 'lucide-react';
import {
    candidateService,
    type Candidate,
    type CreateCandidatePayload,
} from '@/modules/candidates/services/candidateService';
import { toDateInputValue } from '@/modules/candidates/candidateFormUtils';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { usePatchCandidate } from '@/modules/candidates/hooks/usePatchCandidate';
import { cn } from '@/lib/utils';
import type { Job } from '@/modules/jobs/services/jobsService';
import { jobsService } from '@/modules/jobs/services/jobsService';
import {
    fetchInterviewStageChoices,
    fetchJobScreeningOverview,
    saveInterviewQna,
    type InterviewStageChoice,
} from '@/modules/jobs/services/screeningService';
import type { JobScreeningQuestion, ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';
import { getApiError } from '@/lib/apiUtils';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormActionFooter } from '@/components/ui/FormActionFooter';
import type { SaveStatus } from '@/components/ui/SaveStatusIndicator';
import { CandidateStatusSelect } from '@/modules/candidates/components/CandidateStatusSelect';
import {
    CandidateNotesPanel,
    type NotesPanelFooterState,
} from '@/modules/candidates/components/CandidateNotesPanel';
import { BestMatchNotesCell } from '@/modules/jobs/components/BestMatchNotesCell';
import { candidateKeys, invalidateCandidatePipelineCaches } from '@/modules/candidates/queryKeys';
import { PHONE_EXAMPLE_PLACEHOLDER } from '@/modules/candidates/validation/candidateValidation';
import { WhatsAppBrandIcon } from '@/brand';
import { InstantHoverTooltip } from '@/components/ui/InstantHoverTooltip';
import { toast } from 'sonner';

const PAGE_SIZE = 10;
const INTERVIEW_ROUNDS = ['', 'HR', 'L1', 'L2', 'Manager', 'Final'] as const;
const INTERVIEW_STATUSES = ['', 'scheduled', 'completed', 'rejected', 'selected'] as const;
type SortKey = 'expected_ctc' | 'years_of_experience';
type SortState = { key: SortKey; direction: 'asc' | 'desc' } | null;
type ExpandedDetailTab = 'screening' | 'notes';
type DragPosition = { x: number; y: number };
type WindowRect = { x: number; y: number; width: number; height: number };
type ResizeHandle = 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

const WINDOW_MIN_WIDTH = 900;
const WINDOW_MIN_HEIGHT = 500;
const WINDOW_MAX_WIDTH_RATIO = 0.95;
const WINDOW_MAX_HEIGHT_RATIO = 0.92;
const WINDOW_DEFAULT_WIDTH_RATIO = 0.85;
const WINDOW_DEFAULT_HEIGHT_RATIO = 0.75;
const WINDOW_VIEWPORT_PADDING = 16;
const DASHBOARD_SIDEBAR_OFFSET_PX = 168;
const DESKTOP_BREAKPOINT_PX = 1024;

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

function displayValue(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    return String(value);
}

function compactMoney(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
    if (!Number.isFinite(n)) return String(value);
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);
}

function formatDate(value: unknown): string {
    if (!value) return '—';
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatJobAtsScore(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    const n = typeof value === 'number' ? value : Number(String(value));
    if (!Number.isFinite(n)) return '—';
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function jobAtsFeedbackTooltip(feedback: Candidate['job_ats_feedback']): string | undefined {
    if (!feedback || typeof feedback !== 'object') return undefined;
    const skip = new Set([
        'raw_score',
        'normalized_score',
        'scoring_version',
        'mandatory_gate_triggered',
        'score_before_cap',
        'mandatory_match_ratio',
        'mandatory_skills_meta',
        'optional_skills_meta',
        'total_score',
    ]);
    const lines: string[] = [];
    for (const [key, val] of Object.entries(feedback)) {
        if (skip.has(key) || key.endsWith('_meta')) continue;
        if (val === null || val === undefined || val === '') continue;
        if (typeof val === 'object') continue;
        lines.push(`${key.replace(/_/g, ' ')}: ${val}`);
    }
    return lines.length > 0 ? lines.join('\n') : undefined;
}

function jobAtsScoreClass(score: unknown): string {
    const n = typeof score === 'number' ? score : Number(String(score));
    if (!Number.isFinite(n)) return 'text-gray-400';
    if (n >= 75) return 'font-medium text-emerald-700';
    if (n >= 50) return 'font-medium text-amber-700';
    return 'font-medium text-rose-700';
}

type BestMatchInlineEditableField =
    | 'full_name'
    | 'primary_email'
    | 'phone'
    | 'current_title'
    | 'current_designation'
    | 'current_location'
    | 'years_of_experience'
    | 'expected_joining'
    | 'expected_ctc'
    | 'current_ctc'
    | 'notice_period';

type BestMatchInlineDraft = {
    full_name: string;
    primary_email: string;
    phone: string;
    current_title: string;
    current_designation: string;
    current_location: string;
    years_of_experience: string;
    expected_joining: string;
    expected_ctc: string;
    current_ctc: string;
    notice_period: string;
};

const BEST_MATCH_INLINE_INPUT =
    'h-7 w-full min-w-0 max-w-full rounded-lg border border-purple-200 bg-white px-2 text-[11px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400';
const BEST_MATCH_EDITABLE_CELL = 'cursor-text';

function buildBestMatchInlineDraft(candidate: Candidate): BestMatchInlineDraft {
    return {
        full_name: candidate.full_name || '',
        primary_email: candidate.primary_email || '',
        phone: candidate.phone || '',
        current_title: candidate.current_title || '',
        current_designation: candidate.current_designation || '',
        current_location: candidate.current_location || '',
        years_of_experience:
            candidate.years_of_experience != null ? String(candidate.years_of_experience) : '',
        expected_joining: toDateInputValue(candidate.expected_joining_date ?? candidate.expected_joining ?? undefined),
        expected_ctc: (() => {
            const raw = candidate.expected_salary ?? candidate.expected_ctc;
            return raw != null && raw !== '' ? String(raw) : '';
        })(),
        current_ctc: candidate.current_ctc != null ? String(candidate.current_ctc) : '',
        notice_period: candidate.notice_period || '',
    };
}

function SortHeader({
    label,
    sortKey,
    sort,
    onSort,
    align = 'left',
}: {
    label: string;
    sortKey: SortKey;
    sort: SortState;
    onSort: (key: SortKey) => void;
    align?: 'left' | 'right';
}) {
    const active = sort?.key === sortKey;
    const indicator = active ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
    return (
        <button
            type="button"
            onClick={() => onSort(sortKey)}
            className={`inline-flex items-center gap-1 hover:text-blue-800 ${align === 'right' ? 'justify-end text-right' : ''}`}
            aria-label={`Sort by ${label}`}
        >
            {label}
            <span aria-hidden>{indicator}</span>
        </button>
    );
}

function viewportSidebarOffset(): number {
    if (typeof window === 'undefined') return 0;
    return window.innerWidth >= DESKTOP_BREAKPOINT_PX ? DASHBOARD_SIDEBAR_OFFSET_PX : 0;
}

function windowLimits() {
    if (typeof window === 'undefined') {
        return {
            leftBound: 0,
            rightBound: 1400,
            topBound: 0,
            bottomBound: 900,
            minWidth: WINDOW_MIN_WIDTH,
            minHeight: WINDOW_MIN_HEIGHT,
            maxWidth: 1400,
            maxHeight: 828,
        };
    }
    const leftBound = viewportSidebarOffset() + WINDOW_VIEWPORT_PADDING;
    const rightBound = window.innerWidth - WINDOW_VIEWPORT_PADDING;
    const topBound = WINDOW_VIEWPORT_PADDING;
    const bottomBound = window.innerHeight - WINDOW_VIEWPORT_PADDING;
    const availableWidth = Math.max(320, rightBound - leftBound);
    const availableHeight = Math.max(320, bottomBound - topBound);
    const maxWidth = Math.min(window.innerWidth * WINDOW_MAX_WIDTH_RATIO, availableWidth);
    const maxHeight = Math.min(window.innerHeight * WINDOW_MAX_HEIGHT_RATIO, availableHeight);
    return {
        leftBound,
        rightBound,
        topBound,
        bottomBound,
        minWidth: Math.min(WINDOW_MIN_WIDTH, availableWidth),
        minHeight: Math.min(WINDOW_MIN_HEIGHT, availableHeight),
        maxWidth,
        maxHeight: Math.max(Math.min(WINDOW_MIN_HEIGHT, availableHeight), maxHeight),
    };
}

function clampWindowRect(rect: WindowRect): WindowRect {
    const limits = windowLimits();
    const width = Math.min(Math.max(rect.width, limits.minWidth), limits.maxWidth);
    const height = Math.min(Math.max(rect.height, limits.minHeight), limits.maxHeight);
    const x = Math.min(Math.max(rect.x, limits.leftBound), limits.rightBound - width);
    const y = Math.min(Math.max(rect.y, limits.topBound), limits.bottomBound - height);
    return { x, y, width, height };
}

function initialWindowRect(): WindowRect {
    if (typeof window === 'undefined') {
        return { x: 0, y: 0, width: 1200, height: 700 };
    }
    const limits = windowLimits();
    const availableWidth = limits.rightBound - limits.leftBound;
    const availableHeight = limits.bottomBound - limits.topBound;
    const width = Math.min(
        Math.max(window.innerWidth * WINDOW_DEFAULT_WIDTH_RATIO, limits.minWidth),
        limits.maxWidth,
    );
    const height = Math.min(
        Math.max(window.innerHeight * WINDOW_DEFAULT_HEIGHT_RATIO, limits.minHeight),
        limits.maxHeight,
    );
    return clampWindowRect({
        width,
        height,
        x: limits.leftBound + Math.max(0, (availableWidth - width) / 2),
        y: limits.topBound + Math.max(0, (availableHeight - height) / 2),
    });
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
        current_title: candidate.current_title ?? null,
        years_of_experience: candidate.years_of_experience ?? null,
        expected_ctc: candidate.expected_ctc ?? null,
        expected_salary: candidate.expected_salary ?? candidate.expected_ctc ?? null,
        expected_joining: candidate.expected_joining ?? null,
        expected_joining_date: candidate.expected_joining_date ?? candidate.expected_joining ?? null,
        current_ctc: candidate.current_ctc ?? null,
        notice_period: candidate.notice_period ?? null,
        current_designation: candidate.current_designation ?? null,
        current_location: candidate.current_location ?? null,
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

function isScreeningRowDirty(
    draft: ScreeningOverviewRow | null,
    saved: ScreeningOverviewRow | null | undefined,
): boolean {
    if (!draft) return false;
    if (!saved) return hasScreeningContent(draft);
    const draftDetail = draft.interview_detail ?? emptyInterviewDetail();
    const savedDetail = saved.interview_detail ?? emptyInterviewDetail();
    if (
        draftDetail.interview_round !== savedDetail.interview_round ||
        draftDetail.interview_status !== savedDetail.interview_status
    ) {
        return true;
    }
    if (draft.questions.length !== saved.questions.length) return true;
    return draft.questions.some((q, index) => {
        const baseline = saved.questions[index];
        if (!baseline) return true;
        return (
            q.question !== baseline.question ||
            q.answer !== baseline.answer ||
            q.remarks !== baseline.remarks ||
            q.stage !== baseline.stage ||
            q.rating !== baseline.rating
        );
    });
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
    hideFooter?: boolean;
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
    hideFooter = false,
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
                        {!hideFooter ? (
                            <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={onAddQuestion}>
                                <Plus className="h-4 w-4" />
                                Add Question
                            </Button>
                        ) : null}
                    </div>

                    {row.questions.length === 0 ? (
                        <p className="rounded-lg bg-gray-50 py-6 text-center text-sm text-gray-500">
                            No questions yet.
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
                                            <span className="mb-1 block text-xs font-medium text-gray-600">
                                                Question <span className="text-red-500">*</span>
                                            </span>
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

            {!hideFooter ? (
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
            ) : null}
        </div>
    );
}

export function JobBestMatchesModal({ job, open, onClose, onPipelineChanged }: Props) {
    const [page, setPage] = useState(1);
    const [selectAllError, setSelectAllError] = useState('');
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [selectingAllMatches, setSelectingAllMatches] = useState(false);
    const [shareFeedback, setShareFeedback] = useState<string | null>(null);
    const [sendMenuOpen, setSendMenuOpen] = useState(false);
    const [expandedCandidateId, setExpandedCandidateId] = useState<number | null>(null);
    const [expandedDetailTab, setExpandedDetailTab] = useState<ExpandedDetailTab>('screening');
    const [draftsByCandidate, setDraftsByCandidate] = useState<Record<number, ScreeningOverviewRow>>({});
    const [savingCandidateId, setSavingCandidateId] = useState<number | null>(null);
    const [panelSaveError, setPanelSaveError] = useState('');
    const [panelSaveMessage, setPanelSaveMessage] = useState('');
    const [sort, setSort] = useState<SortState>(null);
    const [windowRect, setWindowRect] = useState<WindowRect>(() => initialWindowRect());
    const [isDragging, setIsDragging] = useState(false);
    const [isResizing, setIsResizing] = useState(false);
    const modalRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{
        pointerId: number;
        startPointer: DragPosition;
        startRect: WindowRect;
    } | null>(null);
    const resizeRef = useRef<{
        pointerId: number;
        handle: ResizeHandle;
        startPointer: DragPosition;
        startRect: WindowRect;
    } | null>(null);
    const headerCheckboxRef = useRef<HTMLInputElement>(null);
    const selectedCandidateLabelsRef = useRef<Map<number, string>>(new Map());
    const sendMenuRef = useRef<HTMLDivElement>(null);
    const queryClient = useQueryClient();
    const patchCandidate = usePatchCandidate();
    const [inlineEditingCell, setInlineEditingCell] = useState<{
        id: string;
        field: BestMatchInlineEditableField;
    } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<BestMatchInlineDraft | null>(null);
    const [inlineSavingCellKey, setInlineSavingCellKey] = useState<string | null>(null);
    const [notesFooterState, setNotesFooterState] = useState<NotesPanelFooterState | null>(null);
    const notesFooterStateRef = useRef<NotesPanelFooterState | null>(null);
    const saveScreeningRef = useRef<() => void>(() => {});
    const [removeConfirmCandidate, setRemoveConfirmCandidate] = useState<{ id: number; name: string } | null>(null);
    const [removingCandidateId, setRemovingCandidateId] = useState<number | null>(null);

    const jobIdNum = job?.id != null ? Number(job.id) : 0;
    const ordering = sort ? `${sort.direction === 'desc' ? '-' : ''}${sort.key}` : undefined;
    const listQuery = useQuery({
        queryKey: candidateKeys.bestMatch(jobIdNum, page, PAGE_SIZE, ordering),
        enabled: open && Number.isFinite(jobIdNum) && jobIdNum > 0,
        queryFn: async ({ signal }) => {
            const res = await candidateService.getCandidates(
                { best_match_job: jobIdNum, page, ordering },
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
            setWindowRect(initialWindowRect());
            setIsDragging(false);
            setIsResizing(false);
            dragRef.current = null;
            resizeRef.current = null;
            setSelectedIds(new Set());
            setPage(1);
            setSelectingAllMatches(false);
            setShareFeedback(null);
            setSendMenuOpen(false);
            setSelectAllError('');
            setExpandedCandidateId(null);
            setExpandedDetailTab('screening');
            setDraftsByCandidate({});
            setSavingCandidateId(null);
            setPanelSaveError('');
            setPanelSaveMessage('');
            setSort(null);
            setInlineEditingCell(null);
            setInlineDraft(null);
            setInlineSavingCellKey(null);
            setNotesFooterState(null);
            notesFooterStateRef.current = null;
            selectedCandidateLabelsRef.current.clear();
            setRemoveConfirmCandidate(null);
            setRemovingCandidateId(null);
            return;
        }
        setWindowRect(initialWindowRect());
        setIsDragging(false);
        setIsResizing(false);
        dragRef.current = null;
        resizeRef.current = null;
        setSelectedIds(new Set());
        setPage(1);
        setShareFeedback(null);
        setSelectAllError('');
        setExpandedCandidateId(null);
        setExpandedDetailTab('screening');
        setDraftsByCandidate({});
        setSavingCandidateId(null);
        setPanelSaveError('');
        setPanelSaveMessage('');
        setSort(null);
        setInlineEditingCell(null);
        setInlineDraft(null);
        setInlineSavingCellKey(null);
        setNotesFooterState(null);
        notesFooterStateRef.current = null;
        selectedCandidateLabelsRef.current.clear();
    }, [open, job?.id]);

    const handleNotesFooterStateChange = useCallback((state: NotesPanelFooterState | null) => {
        notesFooterStateRef.current = state;
        setNotesFooterState(state);
    }, []);

    const startInlineEdit = useCallback((candidate: Candidate, field: BestMatchInlineEditableField) => {
        setInlineEditingCell({ id: String(candidate.id), field });
        setInlineDraft(buildBestMatchInlineDraft(candidate));
    }, []);

    const cancelInlineEdit = useCallback(() => {
        setInlineEditingCell(null);
        setInlineDraft(null);
    }, []);

    const updateInlineDraft = useCallback((key: keyof BestMatchInlineDraft, value: string) => {
        setInlineDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    }, []);

    const isInlineEditingCell = useCallback(
        (candidate: Candidate, field: BestMatchInlineEditableField) =>
            inlineEditingCell?.id === String(candidate.id) && inlineEditingCell.field === field,
        [inlineEditingCell],
    );

    const isInlineSavingCell = useCallback(
        (candidate: Candidate, field: BestMatchInlineEditableField) =>
            inlineSavingCellKey === `${String(candidate.id)}:${field}`,
        [inlineSavingCellKey],
    );

    const saveInlineEdit = useCallback(
        async (candidate: Candidate) => {
            if (!candidate.id || !inlineDraft || !inlineEditingCell) return;
            const cellKey = `${String(candidate.id)}:${inlineEditingCell.field}`;
            setInlineSavingCellKey(cellKey);
            try {
                const payload: Partial<CreateCandidatePayload> = {};
                switch (inlineEditingCell.field) {
                    case 'full_name':
                        payload.full_name = inlineDraft.full_name.trim();
                        break;
                    case 'primary_email':
                        payload.primary_email = inlineDraft.primary_email.trim();
                        break;
                    case 'phone':
                        payload.phone = inlineDraft.phone.trim();
                        break;
                    case 'current_title':
                        payload.current_title = inlineDraft.current_title.trim();
                        break;
                    case 'current_designation':
                        payload.current_designation = inlineDraft.current_designation.trim();
                        break;
                    case 'current_location':
                        payload.current_location = inlineDraft.current_location.trim();
                        break;
                    case 'years_of_experience':
                        payload.years_of_experience = inlineDraft.years_of_experience.trim()
                            ? Number(inlineDraft.years_of_experience)
                            : undefined;
                        break;
                    case 'expected_joining':
                        payload.expected_joining = inlineDraft.expected_joining.trim()
                            ? inlineDraft.expected_joining.trim().slice(0, 10)
                            : null;
                        break;
                    case 'expected_ctc':
                        payload.expected_ctc = inlineDraft.expected_ctc.trim()
                            ? Number(inlineDraft.expected_ctc)
                            : undefined;
                        break;
                    case 'current_ctc':
                        payload.current_ctc = inlineDraft.current_ctc.trim()
                            ? Number(inlineDraft.current_ctc)
                            : undefined;
                        break;
                    case 'notice_period':
                        payload.notice_period = inlineDraft.notice_period.trim();
                        break;
                }
                await patchCandidate.mutateAsync({ id: candidate.id, data: payload });
                cancelInlineEdit();
            } catch {
                // usePatchCandidate shows toast on error
            } finally {
                setInlineSavingCellKey(null);
            }
        },
        [cancelInlineEdit, inlineDraft, inlineEditingCell, patchCandidate],
    );

    const handleInlineKeyDown = useCallback(
        async (
            e: React.KeyboardEvent<HTMLInputElement>,
            candidate: Candidate,
        ) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                cancelInlineEdit();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                await saveInlineEdit(candidate);
            }
        },
        [cancelInlineEdit, saveInlineEdit],
    );

    const renderInlineEditControls = useCallback(
        (candidate: Candidate, field: BestMatchInlineEditableField) => {
            const isSaving = isInlineSavingCell(candidate, field);
            return (
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            void saveInlineEdit(candidate);
                        }}
                        disabled={isSaving}
                        title="Save"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60"
                    >
                        {isSaving ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                            <Check className="h-3 w-3" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            cancelInlineEdit();
                        }}
                        disabled={isSaving}
                        title="Cancel"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60"
                    >
                        <X className="h-3 w-3" />
                    </button>
                </div>
            );
        },
        [cancelInlineEdit, isInlineSavingCell, saveInlineEdit],
    );

    useEffect(() => {
        if (!open) return;
        const onResize = () => setWindowRect((rect) => clampWindowRect(rect));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
                return;
            }
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                const notesState = notesFooterStateRef.current;
                if (expandedDetailTab === 'notes' && notesState?.canSave) {
                    notesState.save();
                    return;
                }
                if (expandedDetailTab === 'screening' && expandedCandidateId !== null) {
                    saveScreeningRef.current();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [expandedCandidateId, expandedDetailTab, onClose, open]);

    useEffect(() => {
        setExpandedCandidateId(null);
        setExpandedDetailTab('screening');
        setDraftsByCandidate({});
        setPanelSaveError('');
        setPanelSaveMessage('');
        setNotesFooterState(null);
        notesFooterStateRef.current = null;
    }, [page, ordering]);

    useEffect(() => {
        if (expandedDetailTab !== 'notes') {
            setNotesFooterState(null);
            notesFooterStateRef.current = null;
        }
    }, [expandedDetailTab, expandedCandidateId]);

    const toggleSort = useCallback((key: SortKey) => {
        setPage(1);
        setSort((prev) => {
            if (!prev || prev.key !== key) return { key, direction: 'desc' };
            if (prev.direction === 'desc') return { key, direction: 'asc' };
            return null;
        });
    }, []);

    const handleHeaderPointerDown = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-no-drag="true"]')) return;

            dragRef.current = {
                pointerId: event.pointerId,
                startPointer: { x: event.clientX, y: event.clientY },
                startRect: windowRect,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            setIsDragging(true);
        },
        [windowRect],
    );

    const handleHeaderPointerMove = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            const active = dragRef.current;
            if (!active || active.pointerId !== event.pointerId) return;
            event.preventDefault();
            setWindowRect(
                clampWindowRect({
                    ...active.startRect,
                    x: active.startRect.x + event.clientX - active.startPointer.x,
                    y: active.startRect.y + event.clientY - active.startPointer.y,
                }),
            );
        },
        [],
    );

    const stopDragging = useCallback((event?: React.PointerEvent<HTMLDivElement>) => {
        if (event && dragRef.current?.pointerId === event.pointerId && event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        dragRef.current = null;
        setIsDragging(false);
    }, []);

    const handleResizePointerDown = useCallback(
        (handle: ResizeHandle) => (event: React.PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            resizeRef.current = {
                pointerId: event.pointerId,
                handle,
                startPointer: { x: event.clientX, y: event.clientY },
                startRect: windowRect,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            setIsResizing(true);
        },
        [windowRect],
    );

    const handleResizePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        const active = resizeRef.current;
        if (!active || active.pointerId !== event.pointerId) return;
        event.preventDefault();
        const dx = event.clientX - active.startPointer.x;
        const dy = event.clientY - active.startPointer.y;
        const next = { ...active.startRect };

        if (active.handle.includes('right')) {
            next.width = active.startRect.width + dx;
        }
        if (active.handle.includes('left')) {
            next.x = active.startRect.x + dx;
            next.width = active.startRect.width - dx;
        }
        if (active.handle.includes('bottom')) {
            next.height = active.startRect.height + dy;
        }
        if (active.handle.includes('top')) {
            next.y = active.startRect.y + dy;
            next.height = active.startRect.height - dy;
        }

        const limits = windowLimits();
        next.width = Math.min(Math.max(next.width, limits.minWidth), limits.maxWidth);
        next.height = Math.min(Math.max(next.height, limits.minHeight), limits.maxHeight);
        if (active.handle.includes('left')) {
            next.x = active.startRect.x + active.startRect.width - next.width;
        }
        if (active.handle.includes('top')) {
            next.y = active.startRect.y + active.startRect.height - next.height;
        }
        setWindowRect(clampWindowRect(next));
    }, []);

    const stopResizing = useCallback((event?: React.PointerEvent<HTMLDivElement>) => {
        if (event && resizeRef.current?.pointerId === event.pointerId && event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        resizeRef.current = null;
        setIsResizing(false);
    }, []);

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
        (id: number, tab: ExpandedDetailTab = 'screening') => {
            const sameCandidate = expandedCandidateId === id;
            const closing = sameCandidate && tab === expandedDetailTab;

            setPanelSaveError('');
            setPanelSaveMessage('');

            if (closing) {
                setExpandedCandidateId(null);
                setExpandedDetailTab('screening');
                setDraftsByCandidate((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                });
                return;
            }

            if (sameCandidate && tab !== expandedDetailTab) {
                setExpandedDetailTab(tab);
                return;
            }

            setDraftsByCandidate((prev) => {
                const next = { ...prev };
                if (expandedCandidateId !== null) delete next[expandedCandidateId];
                return next;
            });
            setExpandedCandidateId(id);
            setExpandedDetailTab(tab);
        },
        [expandedCandidateId, expandedDetailTab],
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

    const handleFooterAddQuestion = useCallback(() => {
        if (expandedCandidateId === null) return;
        setDraftsByCandidate((prev) => {
            const existing = prev[expandedCandidateId];
            const row =
                existing ??
                (screeningQuery.data ? cloneRow(screeningQuery.data) : null);
            if (!row) return prev;
            return {
                ...prev,
                [expandedCandidateId]: {
                    ...row,
                    questions: [...row.questions, newClientQuestion()],
                },
            };
        });
    }, [expandedCandidateId, screeningQuery.data]);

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

    const handleConfirmRemoveFromShortlist = useCallback(async () => {
        if (!removeConfirmCandidate || !jobIdNum) return;
        setRemovingCandidateId(removeConfirmCandidate.id);
        try {
            await jobsService.removeFromShortlist(jobIdNum, removeConfirmCandidate.id);
            toast.success('Candidate removed from shortlist.');
            if (expandedCandidateId === removeConfirmCandidate.id) {
                setExpandedCandidateId(null);
            }
            setSelectedIds((prev) => {
                const next = new Set(prev);
                next.delete(removeConfirmCandidate.id);
                return next;
            });
            setRemoveConfirmCandidate(null);
            await invalidateCandidatePipelineCaches(queryClient, { jobId: jobIdNum });
            onPipelineChanged?.();
            const refetch = await listQuery.refetch();
            const nextCount = refetch.data?.count ?? 0;
            if (nextCount > 0 && page > 1 && (page - 1) * PAGE_SIZE >= nextCount) {
                setPage((p) => Math.max(1, p - 1));
            }
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to remove candidate from shortlist.');
        } finally {
            setRemovingCandidateId(null);
        }
    }, [
        expandedCandidateId,
        jobIdNum,
        listQuery,
        onPipelineChanged,
        page,
        queryClient,
        removeConfirmCandidate,
    ]);

    saveScreeningRef.current = () => {
        void saveExpandedScreening();
    };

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
                    ordering,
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
    }, [job?.id, ordering, totalCount, selectedIds]);

    const clearSelection = useCallback(() => {
        setSelectedIds(new Set());
    }, []);

    useEffect(() => {
        if (!shareFeedback) return;
        const t = window.setTimeout(() => setShareFeedback(null), 2500);
        return () => window.clearTimeout(t);
    }, [shareFeedback]);

    useEffect(() => {
        if (!sendMenuOpen) return;
        const onPointerDown = (event: MouseEvent) => {
            if (!sendMenuRef.current?.contains(event.target as Node)) {
                setSendMenuOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setSendMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [sendMenuOpen]);

    useEffect(() => {
        if (selectedIds.size === 0 && sendMenuOpen) {
            setSendMenuOpen(false);
        }
    }, [selectedIds, sendMenuOpen]);

    const shareSelected = useCallback(async () => {
        if (!job || selectedIds.size === 0) return;
        const roleTitle = job.client_job_designation ?? job.industry_designation ?? 'Role';
        const company = job.lead?.company_name?.trim() || 'Company';
        const header = `Short Listed — ${company} · ${roleTitle}`;
        const ids = [...selectedIds].sort((a, b) => a - b);
        const lines = ids.map((id) => {
            const line = selectedCandidateLabelsRef.current.get(id);
            return line ? `• ${line}` : `• Candidate ID ${id}`;
        });
        const text = `${header}\n${lines.join('\n')}`;

        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: 'Short Listed', text });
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

    const openSendPlaceholder = useCallback((channel: 'Email' | 'WhatsApp') => {
        setSendMenuOpen(false);
        toast(`${channel} send functionality will be implemented in a future release.`);
    }, []);

    if (!open || !job) return null;

    const title = job.client_job_designation ?? job.industry_designation ?? 'Job';
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    const showingFrom = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const showingTo = Math.min(page * PAGE_SIZE, totalCount);
    const allMatchesSelected = totalCount > 0 && selectedIds.size === totalCount;

    const expandedScreeningDraft =
        expandedCandidateId !== null
            ? draftsByCandidate[expandedCandidateId] ?? screeningQuery.data ?? null
            : null;
    const screeningDirty = isScreeningRowDirty(expandedScreeningDraft, screeningQuery.data ?? undefined);
    const screeningSaving = savingCandidateId === expandedCandidateId;
    const notesFooterActive = expandedCandidateId !== null && expandedDetailTab === 'notes';
    const screeningFooterActive =
        expandedCandidateId !== null && expandedDetailTab === 'screening' && !screeningQuery.isLoading;

    let footerSaveStatus: SaveStatus = 'saved';
    if (notesFooterActive && notesFooterState) {
        footerSaveStatus = notesFooterState.status;
    } else if (screeningFooterActive) {
        footerSaveStatus = screeningSaving ? 'saving' : screeningDirty ? 'unsaved' : 'saved';
    }

    const paginationLeading =
        totalCount > 0 ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span>
                    Showing {showingFrom}–{showingTo} of {totalCount}
                </span>
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loading || page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="h-8 gap-1"
                        aria-label="Previous page"
                    >
                        <ChevronLeft className="h-4 w-4" aria-hidden />
                        Prev
                    </Button>
                    <span className="min-w-[3rem] text-center tabular-nums">
                        {page} / {totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loading || page >= totalPages}
                        onClick={() => setPage((p) => p + 1)}
                        className="h-8 gap-1"
                        aria-label="Next page"
                    >
                        Next
                        <ChevronRight className="h-4 w-4" aria-hidden />
                    </Button>
                </div>
            </div>
        ) : null;

    const screeningFooterSecondaryButtonClass =
        'inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-[#7C3AED] shadow-sm transition hover:border-purple-200 hover:bg-purple-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';

    const footerSecondaryActions =
        notesFooterActive && notesFooterState ? (
            <>
                <button
                    type="button"
                    onClick={notesFooterState.startNew}
                    className={screeningFooterSecondaryButtonClass}
                >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden />
                    New note
                </button>
                <button
                    type="button"
                    disabled={!notesFooterState.canEdit}
                    onClick={notesFooterState.startEdit}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45"
                    aria-label="Edit selected note"
                >
                    <FileEdit className="h-4 w-4 shrink-0" aria-hidden />
                    Edit
                </button>
                {notesFooterState.canDelete ? (
                    <button
                        type="button"
                        disabled={notesFooterState.isDeleting}
                        onClick={notesFooterState.deleteSelected}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-600 shadow-sm transition hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 disabled:opacity-50"
                        aria-label="Delete selected note"
                    >
                        {notesFooterState.isDeleting ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                            <Trash2 className="h-4 w-4" aria-hidden />
                        )}
                        Delete
                    </button>
                ) : null}
            </>
        ) : screeningFooterActive ? (
            <button
                type="button"
                disabled={screeningSaving || !expandedScreeningDraft}
                onClick={handleFooterAddQuestion}
                className={screeningFooterSecondaryButtonClass}
                aria-label="Add screening question"
            >
                <Plus className="h-4 w-4 shrink-0" aria-hidden />
                Add question
            </button>
        ) : undefined;

    const footerPrimaryAction =
        notesFooterActive && notesFooterState
            ? {
                  label: 'Save note',
                  onClick: notesFooterState.save,
                  disabled: !notesFooterState.canSave,
                  loading: notesFooterState.status === 'saving',
                  ariaLabel: 'Save note changes',
              }
            : screeningFooterActive
              ? {
                    label: 'Save screening',
                    onClick: () => saveScreeningRef.current(),
                    disabled:
                        screeningSaving ||
                        !hasScreeningContent(expandedScreeningDraft) ||
                        !screeningDirty,
                    loading: screeningSaving,
                    ariaLabel: 'Save screening Q and A',
                }
              : undefined;

    const showFooterStatus = Boolean((notesFooterActive && notesFooterState) || screeningFooterActive);

    return (
        <div
            className="fixed inset-y-0 left-0 right-0 z-[70] flex items-center justify-center overflow-hidden bg-black/35 p-2 sm:p-3 lg:left-[10.5rem] lg:bg-transparent lg:p-4"
            onClick={onClose}
        >
            <div
                ref={modalRef}
                className={`fixed flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl shadow-black/20 ${
                    isDragging || isResizing
                        ? 'select-none shadow-black/30 transition-none'
                        : 'transition-[box-shadow,opacity,transform] duration-150'
                }`}
                style={{
                    left: windowRect.x,
                    top: windowRect.y,
                    width: windowRect.width,
                    height: windowRect.height,
                }}
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="best-matches-title"
            >
                <div
                    className={`flex touch-none select-none items-start justify-between gap-4 border-b border-gray-100 px-4 py-3 sm:px-5 sm:py-4 ${
                        isDragging ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                    onPointerDown={handleHeaderPointerDown}
                    onPointerMove={handleHeaderPointerMove}
                    onPointerUp={stopDragging}
                    onPointerCancel={stopDragging}
                >
                    <div className="min-w-0">
                        <h2 id="best-matches-title" className="text-lg font-semibold text-gray-900">
                            Short Listed
                        </h2>
                        <p className="mt-0.5 truncate text-sm text-gray-500" title={`${job.lead?.company_name ?? ''} — ${title}`}>
                            <span className="font-medium text-gray-700">{job.lead?.company_name ?? 'Company'}</span>
                            {' · '}
                            {title}
                        </p>
                    </div>
                    <button
                        type="button"
                        data-no-drag="true"
                        onClick={onClose}
                        className="shrink-0 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                        aria-label="Close"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div
                    className="absolute inset-y-3 left-0 z-50 w-2 cursor-ew-resize"
                    onPointerDown={handleResizePointerDown('left')}
                    onPointerMove={handleResizePointerMove}
                    onPointerUp={stopResizing}
                    onPointerCancel={stopResizing}
                    aria-hidden="true"
                />
                <div
                    className="absolute inset-y-3 right-0 z-50 w-2 cursor-ew-resize"
                    onPointerDown={handleResizePointerDown('right')}
                    onPointerMove={handleResizePointerMove}
                    onPointerUp={stopResizing}
                    onPointerCancel={stopResizing}
                    aria-hidden="true"
                />
                <div
                    className="absolute inset-x-3 bottom-0 z-50 h-2 cursor-ns-resize"
                    onPointerDown={handleResizePointerDown('bottom')}
                    onPointerMove={handleResizePointerMove}
                    onPointerUp={stopResizing}
                    onPointerCancel={stopResizing}
                    aria-hidden="true"
                />
                {[
                    ['bottom-left', 'bottom-0 left-0 cursor-nesw-resize'],
                    ['bottom-right', 'bottom-0 right-0 cursor-nwse-resize'],
                    ['top-left', 'left-0 top-0 cursor-nwse-resize'],
                    ['top-right', 'right-0 top-0 cursor-nesw-resize'],
                ].map(([handle, className]) => (
                    <div
                        key={handle}
                        className={`absolute z-50 h-4 w-4 ${className}`}
                        onPointerDown={handleResizePointerDown(handle as ResizeHandle)}
                        onPointerMove={handleResizePointerMove}
                        onPointerUp={stopResizing}
                        onPointerCancel={stopResizing}
                        aria-hidden="true"
                    />
                ))}

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2 sm:px-5 sm:py-3">
                    {error && (
                        <div className="mb-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {error}
                        </div>
                    )}
                    {totalCount > 0 && (
                        <div className="mb-2 shrink-0 space-y-2">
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
                                        <>
                                            <div className="relative" ref={sendMenuRef}>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={loading || selectingAllMatches}
                                                    onClick={() => setSendMenuOpen((openState) => !openState)}
                                                    className="h-7 gap-1 text-xs text-blue-600 border-blue-200 hover:bg-blue-50"
                                                    aria-label="Send selected candidates"
                                                    aria-expanded={sendMenuOpen}
                                                    aria-haspopup="menu"
                                                >
                                                    <Send className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                                                    Send
                                                </Button>
                                                {sendMenuOpen && (
                                                    <div
                                                        role="menu"
                                                        aria-label="Send options"
                                                        className="absolute right-0 top-full z-50 mt-1 min-w-[11rem] rounded-lg border border-gray-200 bg-white p-1.5 shadow-lg"
                                                    >
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            onClick={() => openSendPlaceholder('Email')}
                                                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-gray-700 transition hover:bg-gray-50"
                                                        >
                                                            <Mail className="h-4 w-4 text-slate-500" />
                                                            Email
                                                        </button>
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            onClick={() => openSendPlaceholder('WhatsApp')}
                                                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-gray-700 transition hover:bg-gray-50"
                                                        >
                                                            <WhatsAppBrandIcon className="h-4 w-4" />
                                                            WhatsApp
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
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
                                        </>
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
                        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-gray-100">
                        <table className="min-w-[1360px] table-fixed text-left text-xs sm:text-sm">
                            <thead className="sticky top-0 z-30 bg-white text-[10px] font-semibold uppercase tracking-wider text-blue-600">
                                <tr className="border-b border-gray-100">
                                    <th className="sticky left-0 z-40 w-8 bg-white py-2 pl-2 pr-1 shadow-[6px_0_10px_-10px_rgba(0,0,0,0.35)]">
                                        <span className="sr-only">Expand</span>
                                    </th>
                                    <th className="sticky left-8 z-40 w-8 bg-white py-2 px-1">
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
                                    <th className="sticky left-16 z-40 w-36 bg-white py-2 px-2">Name</th>
                                    <th className="w-44 py-2 px-2">Email</th>
                                    <th className="w-32 py-2 px-2">Phone</th>
                                    <th className="sticky left-52 z-40 w-36 bg-white py-2 px-2 shadow-[8px_0_12px_-12px_rgba(0,0,0,0.4)]">Status</th>
                                    <th className="w-24 py-2 px-2 text-right">ATS</th>
                                    <th className="w-40 py-2 px-2">Current title</th>
                                    <th className="w-28 py-2 px-2 text-right">
                                        <SortHeader label="Expected Salary" sortKey="expected_ctc" sort={sort} onSort={toggleSort} align="right" />
                                    </th>
                                    <th className="w-28 py-2 px-2">Expected Joining</th>
                                    <th className="w-24 py-2 px-2 text-right">Current CTC</th>
                                    <th className="w-24 py-2 px-2">Notice</th>
                                    <th className="w-40 py-2 px-2">Current Designation</th>
                                    <th className="w-32 py-2 px-2">Location</th>
                                    <th className="w-20 py-2 px-2 text-right">
                                        <SortHeader label="Yrs exp" sortKey="years_of_experience" sort={sort} onSort={toggleSort} align="right" />
                                    </th>
                                    <th className="min-w-[11rem] max-w-[14rem] py-2 px-2 text-left">
                                        <span className="inline-flex items-center gap-1">
                                            Notes
                                            <span title="Latest candidate note preview">
                                                <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                                            </span>
                                        </span>
                                    </th>
                                    <th className="w-16 py-2 px-2 text-center">Resume</th>
                                    <th className="min-w-[9rem] py-2 px-2 text-right">Actions</th>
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
                                    const isAnyInlineEditing = inlineEditingCell?.id === String(c.id);
                                    return (
                                        <Fragment key={String(c.id)}>
                                            <tr
                                                key={String(c.id)}
                                                className={cn(
                                                    'group cursor-pointer border-b border-gray-50 transition hover:bg-purple-50/30',
                                                    isAnyInlineEditing && 'bg-purple-50/50',
                                                )}
                                                onClick={() => {
                                                    if (isAnyInlineEditing) return;
                                                    if (nid !== null) {
                                                        toggleExpandedCandidate(
                                                            nid,
                                                            isExpanded ? expandedDetailTab : 'screening',
                                                        );
                                                    }
                                                }}
                                            >
                                                <td className="sticky left-0 z-20 bg-white py-2 pl-2 pr-1 align-middle shadow-[6px_0_10px_-10px_rgba(0,0,0,0.35)] group-hover:bg-purple-50">
                                                    {nid !== null ? (
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-gray-400 hover:bg-purple-50 hover:text-purple-700 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                                            aria-expanded={isExpanded}
                                                            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} screening QnA for ${c.full_name || 'candidate'}`}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                toggleExpandedCandidate(
                                                                    nid,
                                                                    isExpanded ? expandedDetailTab : 'screening',
                                                                );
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
                                            <td className="sticky left-8 z-20 bg-white px-1 py-2 align-middle group-hover:bg-purple-50">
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
                                            <td
                                                className={cn(
                                                    'sticky left-16 z-20 max-w-36 truncate bg-white px-2 py-2 font-medium text-gray-900 group-hover:bg-purple-50',
                                                    isAnyInlineEditing && 'bg-purple-50',
                                                )}
                                                title={c.full_name || ''}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'full_name');
                                                }}
                                            >
                                                {isInlineEditingCell(c, 'full_name') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="text"
                                                            value={inlineDraft.full_name}
                                                            onChange={(e) => updateInlineDraft('full_name', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Full name"
                                                        />
                                                        {renderInlineEditControls(c, 'full_name')}
                                                    </div>
                                                ) : (
                                                    <Link
                                                        href={`/candidates/${String(c.id)}/contact`}
                                                        className="text-purple-700 hover:underline"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        {c.full_name || '—'}
                                                    </Link>
                                                )}
                                            </td>
                                            <td
                                                className={cn('truncate px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={c.primary_email}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'primary_email');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'primary_email') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="email"
                                                            value={inlineDraft.primary_email}
                                                            onChange={(e) => updateInlineDraft('primary_email', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Email"
                                                        />
                                                        {renderInlineEditControls(c, 'primary_email')}
                                                    </div>
                                                ) : (
                                                    c.primary_email || '—'
                                                )}
                                            </td>
                                            <td
                                                className={cn('truncate px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={c.phone || ''}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'phone');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'phone') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="text"
                                                            value={inlineDraft.phone}
                                                            onChange={(e) => updateInlineDraft('phone', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder={PHONE_EXAMPLE_PLACEHOLDER}
                                                        />
                                                        {renderInlineEditControls(c, 'phone')}
                                                    </div>
                                                ) : (
                                                    c.phone || '—'
                                                )}
                                            </td>
                                            <td className="sticky left-52 z-20 bg-white px-2 py-2 align-middle shadow-[8px_0_12px_-12px_rgba(0,0,0,0.4)] group-hover:bg-purple-50" onClick={(e) => e.stopPropagation()}>
                                                <CandidateStatusSelect
                                                    candidateId={c.id}
                                                    status={c.status || 'new'}
                                                    shortlistJobId={jobIdNum}
                                                />
                                            </td>
                                            <td
                                                className="truncate px-2 py-2 text-right text-gray-600"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <InstantHoverTooltip
                                                    content={
                                                        jobAtsFeedbackTooltip(c.job_ats_feedback) ??
                                                        (c.job_ats_score != null && c.job_ats_score !== ''
                                                            ? `ATS match score: ${formatJobAtsScore(c.job_ats_score)}`
                                                            : 'No ATS score for this job yet')
                                                    }
                                                    className="w-full text-right"
                                                >
                                                    {formatJobAtsScore(c.job_ats_score) === '—' ? (
                                                        <span className="text-gray-400">—</span>
                                                    ) : (
                                                        <span className={jobAtsScoreClass(c.job_ats_score)}>
                                                            {formatJobAtsScore(c.job_ats_score)}
                                                        </span>
                                                    )}
                                                </InstantHoverTooltip>
                                            </td>
                                            <td
                                                className={cn('truncate px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={c.current_title || ''}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'current_title');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'current_title') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="text"
                                                            value={inlineDraft.current_title}
                                                            onChange={(e) => updateInlineDraft('current_title', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Current title"
                                                        />
                                                        {renderInlineEditControls(c, 'current_title')}
                                                    </div>
                                                ) : (
                                                    c.current_title || '—'
                                                )}
                                            </td>
                                            <td
                                                className={cn('px-2 py-2 text-right text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={displayValue(c.expected_salary ?? c.expected_ctc)}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'expected_ctc');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'expected_ctc') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            value={inlineDraft.expected_ctc}
                                                            onChange={(e) => updateInlineDraft('expected_ctc', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Expected salary"
                                                        />
                                                        {renderInlineEditControls(c, 'expected_ctc')}
                                                    </div>
                                                ) : (
                                                    compactMoney(c.expected_salary ?? c.expected_ctc)
                                                )}
                                            </td>
                                            <td
                                                className={cn('px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={displayValue(c.expected_joining_date ?? c.expected_joining)}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'expected_joining');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'expected_joining') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="date"
                                                            value={inlineDraft.expected_joining}
                                                            onChange={(e) => updateInlineDraft('expected_joining', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                        />
                                                        {renderInlineEditControls(c, 'expected_joining')}
                                                    </div>
                                                ) : (
                                                    formatDate(c.expected_joining_date ?? c.expected_joining)
                                                )}
                                            </td>
                                            <td
                                                className={cn('px-2 py-2 text-right text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={displayValue(c.current_ctc)}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'current_ctc');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'current_ctc') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            value={inlineDraft.current_ctc}
                                                            onChange={(e) => updateInlineDraft('current_ctc', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Current CTC"
                                                        />
                                                        {renderInlineEditControls(c, 'current_ctc')}
                                                    </div>
                                                ) : (
                                                    compactMoney(c.current_ctc)
                                                )}
                                            </td>
                                            <td
                                                className={cn('truncate px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={c.notice_period || ''}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'notice_period');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'notice_period') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="text"
                                                            value={inlineDraft.notice_period}
                                                            onChange={(e) => updateInlineDraft('notice_period', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Notice period"
                                                        />
                                                        {renderInlineEditControls(c, 'notice_period')}
                                                    </div>
                                                ) : (
                                                    c.notice_period || '—'
                                                )}
                                            </td>
                                            <td
                                                className={cn('truncate px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={c.current_designation || ''}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'current_designation');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'current_designation') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="text"
                                                            value={inlineDraft.current_designation}
                                                            onChange={(e) => updateInlineDraft('current_designation', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Current designation"
                                                        />
                                                        {renderInlineEditControls(c, 'current_designation')}
                                                    </div>
                                                ) : (
                                                    c.current_designation || '—'
                                                )}
                                            </td>
                                            <td
                                                className={cn('truncate px-2 py-2 text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                title={c.current_location || ''}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'current_location');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'current_location') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="text"
                                                            value={inlineDraft.current_location}
                                                            onChange={(e) => updateInlineDraft('current_location', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Location"
                                                        />
                                                        {renderInlineEditControls(c, 'current_location')}
                                                    </div>
                                                ) : (
                                                    c.current_location || '—'
                                                )}
                                            </td>
                                            <td
                                                className={cn('px-2 py-2 text-right text-gray-600', BEST_MATCH_EDITABLE_CELL)}
                                                onDoubleClick={(e) => {
                                                    e.stopPropagation();
                                                    startInlineEdit(c, 'years_of_experience');
                                                }}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                {isInlineEditingCell(c, 'years_of_experience') && inlineDraft ? (
                                                    <div className="min-w-0 max-w-full space-y-1" onClick={(e) => e.stopPropagation()}>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            step={0.5}
                                                            value={inlineDraft.years_of_experience}
                                                            onChange={(e) => updateInlineDraft('years_of_experience', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                            placeholder="Years"
                                                        />
                                                        {renderInlineEditControls(c, 'years_of_experience')}
                                                    </div>
                                                ) : (
                                                    c.years_of_experience != null ? String(c.years_of_experience) : '—'
                                                )}
                                            </td>
                                            <td
                                                className="max-w-[14rem] bg-slate-50/40 px-2 py-2.5 align-top"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <BestMatchNotesCell
                                                    candidateId={c.id}
                                                    candidateName={c.full_name}
                                                    isNotesExpanded={isExpanded && expandedDetailTab === 'notes'}
                                                    onOpenNotes={
                                                        nid !== null
                                                            ? () => toggleExpandedCandidate(nid, 'notes')
                                                            : undefined
                                                    }
                                                />
                                            </td>
                                            <td className="px-2 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                                                <DocumentOpenButton href={c.resume} title="Open resume">
                                                    <FileText className="h-4 w-4" aria-hidden />
                                                </DocumentOpenButton>
                                            </td>
                                            <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                                                {nid !== null ? (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-7 gap-1 whitespace-nowrap border-red-200 px-2 text-[11px] text-red-700 hover:bg-red-50"
                                                        disabled={removingCandidateId === nid}
                                                        onClick={() =>
                                                            setRemoveConfirmCandidate({
                                                                id: nid,
                                                                name: c.full_name || c.primary_email || 'Candidate',
                                                            })
                                                        }
                                                    >
                                                        {removingCandidateId === nid ? (
                                                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                                        ) : (
                                                            <UserMinus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                                        )}
                                                        Remove
                                                    </Button>
                                                ) : (
                                                    '—'
                                                )}
                                            </td>
                                        </tr>
                                            {isExpanded && (
                                                <tr key={`${String(c.id)}-screening`} className="border-b border-purple-100 bg-purple-50/20">
                                                    <td colSpan={18} className="px-2 py-3 sm:px-4">
                                                        <div className="mb-3 inline-flex rounded-lg border border-purple-100 bg-white p-1 shadow-sm">
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (nid !== null) toggleExpandedCandidate(nid, 'screening');
                                                                }}
                                                                className={cn(
                                                                    'rounded-md px-3 py-1.5 text-[11px] font-semibold transition',
                                                                    expandedDetailTab === 'screening'
                                                                        ? 'bg-purple-600 text-white shadow-sm'
                                                                        : 'text-gray-600 hover:bg-purple-50 hover:text-purple-700',
                                                                )}
                                                            >
                                                                Screening
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (nid !== null) toggleExpandedCandidate(nid, 'notes');
                                                                }}
                                                                className={cn(
                                                                    'rounded-md px-3 py-1.5 text-[11px] font-semibold transition',
                                                                    expandedDetailTab === 'notes'
                                                                        ? 'bg-purple-600 text-white shadow-sm'
                                                                        : 'text-gray-600 hover:bg-purple-50 hover:text-purple-700',
                                                                )}
                                                            >
                                                                Notes
                                                            </button>
                                                        </div>
                                                        {expandedDetailTab === 'screening' ? (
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
                                                                hideFooter
                                                            />
                                                        ) : (
                                                            <div className="overflow-hidden rounded-xl border border-purple-100 bg-white p-4 shadow-sm">
                                                                <CandidateNotesPanel
                                                                    candidateId={c.id}
                                                                    compact
                                                                    textareaId={`best-match-notes-${String(c.id)}`}
                                                                    actionsPlacement="footer"
                                                                    onFooterStateChange={
                                                                        isExpanded && expandedDetailTab === 'notes'
                                                                            ? handleNotesFooterStateChange
                                                                            : undefined
                                                                    }
                                                                />
                                                            </div>
                                                        )}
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

                <FormActionFooter
                    sticky
                    leading={paginationLeading}
                    saveStatus={showFooterStatus ? footerSaveStatus : undefined}
                    secondaryActions={footerSecondaryActions}
                    primaryAction={footerPrimaryAction}
                />
            </div>
            <ConfirmDialog
                open={removeConfirmCandidate !== null}
                title="Remove from Shortlist?"
                message="This candidate will no longer appear in the Shortlisted list. You can shortlist them again later."
                confirmLabel="Remove from Shortlist"
                confirmVariant="danger"
                onCancel={() => {
                    if (removingCandidateId === null) setRemoveConfirmCandidate(null);
                }}
                onConfirm={() => void handleConfirmRemoveFromShortlist()}
            />
        </div>
    );
}
