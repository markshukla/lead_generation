'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Loader2, ChevronDown, ChevronLeft, ChevronRight, Plus, Share2, Check, FileText, FileEdit, Info, UserMinus, BarChart2, Save, Trash2, Download, ArrowUp, ArrowDown, ArrowUpDown, Building2, MapPin, UserRound, CalendarDays, ClipboardList, History, Mail, Pencil } from 'lucide-react';
import {
    candidateService,
    type Candidate,
    type CreateCandidatePayload,
} from '@/modules/candidates/services/candidateService';
import { toDateInputValue } from '@/modules/candidates/candidateFormUtils';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { usePatchCandidate } from '@/modules/candidates/hooks/usePatchCandidate';
import { cn } from '@/lib/utils';
import type { Job, JobOwner } from '@/modules/jobs/services/jobsService';
import { getJobOwnerDisplayFromJob } from '@/modules/jobs/jobOwnerDisplay';
import { jobsService } from '@/modules/jobs/services/jobsService';
import {
    fetchInterviewStageChoices,
    fetchJobScreeningOverview,
    saveInterviewQna,
    type InterviewStageChoice,
} from '@/modules/jobs/services/screeningService';
import type { ScreeningOverviewRow } from '@/modules/jobs/types/jobScreening';
import {
    rowToScreeningWorksheet,
    screeningWorksheetHasContent,
    screeningWorksheetToQuestions,
    type ScreeningWorksheet,
} from '@/modules/jobs/screeningWorksheetUtils';
import { getApiError, isAbortError } from '@/lib/apiUtils';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SendChannelMenu } from '@/components/SendChannelMenu';
import { FormActionFooter } from '@/components/ui/FormActionFooter';
import { TextOverflowTooltip } from '@/components/ui/TextOverflowTooltip';
import { API_ROUTES } from '@/services/apiRoutes';
import type { SaveStatus } from '@/components/ui/SaveStatusIndicator';
import { CandidateStatusSelect } from '@/modules/candidates/components/CandidateStatusSelect';
import {
    CandidateJobCoordinatorSelect,
    patchCandidateCoordinatorInList,
} from '@/modules/candidates/components/CandidateJobCoordinatorSelect';
import {
    CandidateNotesPanel,
    type NotesPanelFooterState,
} from '@/modules/candidates/components/CandidateNotesPanel';
import { BestMatchNotesCell } from '@/modules/jobs/components/BestMatchNotesCell';
import { useBulkNotesPreview } from '@/modules/notes/hooks/useBulkNotesPreview';
import { candidateKeys, invalidateCandidatePipelineCaches } from '@/modules/candidates/queryKeys';
import { PHONE_EXAMPLE_PLACEHOLDER } from '@/modules/candidates/validation/candidateValidation';
import { blockInvalidPhoneSave } from '@/shared/validation/phone';
import { InstantHoverTooltip } from '@/components/ui/InstantHoverTooltip';
import { buildAtsTooltipContent } from '@/modules/jobs/utils/atsScoreFeedback';
import { toast } from 'sonner';
import {
    blockInvalidExpectedJoiningSave,
    todayDateInputValue,
} from '@/shared/validation/expectedJoiningDate';
import { downloadCandidateResumes } from '@/modules/candidates/utils/resumeDownload';
import { BulkEmailModal } from '@/modules/bulk-email/components/BulkEmailModal';
import { BulkWhatsAppModal } from '@/modules/bulk-whatsapp/components/BulkWhatsAppModal';
import type { BulkEmailLaunchConfig } from '@/modules/bulk-email/types';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import { companyMembersToCoordinatorOptions } from '@/modules/companies/coordinatorOptions';
import { companiesService } from '@/modules/companies/services/companiesService';
import { CandidatesListFilterToolbar } from '@/modules/candidates/components/CandidatesListFilterToolbar';
import {
    useCandidateListFilters,
    withBestMatchJobParams,
} from '@/modules/candidates/hooks/useCandidateListFilters';
import { statusFiltersToParam } from '@/modules/candidates/utils/candidateListFilters';
import { ColumnFilterPopover } from '@/shared/table';
import {
    TABLE_HEAD_CELL_COMPACT_CLASS,
    TABLE_HEADER_BORDER_CLASS,
    TABLE_HEADER_BG_CLASS,
    TABLE_HEADER_CLASS,
} from '@/shared/table/tableStyles';
import {
    SHORTLIST_STATUS_COLUMN_FILTER_OPTIONS,
    shortlistStatusFilterChipLabel,
} from '@/modules/jobs/constants/shortlistStatusColumnFilters';
import {
    buildJobContextFromJob,
    createLaunchConfig,
    recipientInputsFromCandidates,
} from '@/modules/bulk-email/utils/recipients';
import { ShortlistStatusReportModal } from '@/modules/jobs/components/ShortlistStatusReportModal';
import { SHORTLIST_EXCLUDED_CANDIDATE_STATUS_VALUES } from '@/modules/jobs/constants/shortlistCandidateStatuses';
import {
    buildShortlistStatusReportModel,
    resolveShortlistReportCandidates,
} from '@/modules/jobs/utils/shortlistReport';

const PAGE_SIZE = 10;
const INTERVIEW_ROUNDS = ['', 'HR', 'L1', 'L2', 'Manager', 'Final'] as const;
const INTERVIEW_STATUSES = ['', 'scheduled', 'completed', 'rejected', 'selected'] as const;
type SortKey =
    | 'expected_ctc'
    | 'expected_joining'
    | 'current_ctc'
    | 'notice_period'
    | 'current_location'
    | 'years_of_experience'
    | 'updated_at';
type SortState = { key: SortKey; direction: 'asc' | 'desc' } | null;
type ExpandedDetailTab = 'screening' | 'notes';
type DragPosition = { x: number; y: number };
type WindowRect = { x: number; y: number; width: number; height: number };
type ResizeHandle = 'left' | 'right' | 'bottom' | 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

const WINDOW_MIN_WIDTH = 960;
const WINDOW_MIN_HEIGHT = 520;
const WINDOW_MAX_WIDTH_RATIO = 1;
const WINDOW_MAX_HEIGHT_RATIO = 0.96;
const WINDOW_DEFAULT_WIDTH_RATIO = 0.95;
const WINDOW_DEFAULT_HEIGHT_RATIO = 0.95;
const WINDOW_VIEWPORT_PADDING = 10;
const DASHBOARD_SIDEBAR_OFFSET_PX = 152;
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

function formatJobTitle(value: unknown): string {
    const trimmed = String(value ?? '')
        .replace(/,\s*$/, '')
        .trim();
    if (!trimmed) return 'Job';
    return trimmed
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => {
            if (/^[A-Z0-9]{2,}$/.test(word)) return word;
            const lower = word.toLowerCase();
            return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join(' ');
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

function formatUpdatedAt(value: unknown): string {
    if (!value) return '—';
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function formatJobAtsScore(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    const n = typeof value === 'number' ? value : Number(String(value));
    if (!Number.isFinite(n)) return '—';
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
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
    'h-9 w-full min-w-0 max-w-full rounded-lg border border-purple-200 bg-white px-3 text-[13px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400';
const BEST_MATCH_EDITABLE_CELL = 'cursor-text min-w-0';
const BEST_MATCH_COLUMNS = [
    { width: '1%' }, // expand
    { width: '1%' }, // checkbox
    { width: '10%' }, // name + email
    { width: '4.5%' }, // phone
    { width: '5%' }, // status
    { width: '9.5%' }, // candidate coordinator
    { width: '3.5%' }, // ATS
    { width: '5%' }, // title
    { width: '5.5%' }, // exp. salary
    { width: '8.5%' }, // joining
    { width: '7.5%' }, // current CTC
    { width: '4%' }, // notice
    { width: '7%' }, // designation
    { width: '6.5%' }, // location
    { width: '3%' }, // yrs exp
    { width: '5.25%' }, // notes
    { width: '3%' }, // resume
    { width: '6%' }, // updated
    { width: '4.25%' }, // actions
] as const;
const BEST_MATCH_TABLE = 'w-full table-fixed border-collapse text-[13px] leading-normal';
const BEST_MATCH_TH = TABLE_HEAD_CELL_COMPACT_CLASS;
const BEST_MATCH_TH_COMPACT = cn(BEST_MATCH_TH, 'px-0');
const BEST_MATCH_TH_NAME = cn(BEST_MATCH_TH, 'pl-9 pr-2 text-left');
const BEST_MATCH_TD =
    'h-[60px] max-h-[64px] px-1.5 py-2 align-middle text-[13px] text-gray-600 overflow-hidden';
const BEST_MATCH_TD_COMPACT = cn(BEST_MATCH_TD, 'px-0');
const BEST_MATCH_TD_NAME = cn(BEST_MATCH_TD, 'min-w-0 pl-9 pr-2 text-left');
const BEST_MATCH_TD_NAME_LINE = 'block truncate text-[14px] font-semibold leading-5 text-gray-900';
const BEST_MATCH_TD_EMAIL_LINE = 'block truncate text-[12px] font-normal leading-5 text-gray-600';
const BEST_MATCH_TD_PHONE = cn(BEST_MATCH_TD, 'pl-0.5 pr-1 whitespace-nowrap text-[13px] font-normal text-gray-700');
const BEST_MATCH_TD_NUMERIC = cn(BEST_MATCH_TD, 'px-2 text-center text-[13px] tabular-nums whitespace-nowrap');
const BEST_MATCH_TD_TRUNC = cn(BEST_MATCH_TD, 'truncate whitespace-nowrap');
const BEST_MATCH_TD_STATUS = cn(BEST_MATCH_TD, 'px-1.5');
const BEST_MATCH_TD_ACTIONS = cn(BEST_MATCH_TD, 'px-2 text-center whitespace-nowrap');

/** ~3 visible note lines at text-[15px] leading-relaxed with space-y-2 */
const JOB_HEADER_NOTES_LIST_HEIGHT_CLASS = 'h-[90px]';
const JOB_HEADER_NOTES_CARD_HEIGHT_CLASS = 'h-[204px]';
const JOB_HEADER_NOTES_LIST_SCROLL_CLASS =
    'overflow-y-auto overflow-x-hidden scroll-smooth break-words whitespace-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/30';

function BestMatchColGroup() {
    return (
        <colgroup>
            {BEST_MATCH_COLUMNS.map((col, index) => (
                <col key={index} style={{ width: col.width }} />
            ))}
        </colgroup>
    );
}

function PlainHeaderLabel({ label }: { label: string }) {
    return (
        <span className="block w-full min-w-0 truncate text-center" title={label}>
            {label}
        </span>
    );
}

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
    alphabetical = false,
}: {
    label: string;
    sortKey: SortKey;
    sort: SortState;
    onSort: (key: SortKey) => void;
    align?: 'left' | 'right' | 'center';
    alphabetical?: boolean;
}) {
    const active = sort?.key === sortKey;
    const direction = active ? sort.direction : null;
    const SortIcon = direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown;
    const tooltip = !active
        ? alphabetical
            ? `Sort ${label}: A to Z`
            : `Sort ${label}: high to low`
        : alphabetical
          ? direction === 'asc'
              ? 'Sorted A to Z - click for Z to A'
              : 'Sorted Z to A - click for A to Z'
          : direction === 'desc'
            ? 'Sorted high to low - click for low to high'
            : 'Sorted low to high - click to clear sort';

    return (
        <InstantHoverTooltip content={tooltip}>
            <button
                type="button"
                onClick={() => onSort(sortKey)}
                className={cn(
                    'group inline-flex w-full min-w-0 flex-col gap-0.5 leading-none hover:text-blue-900',
                    align === 'right' && 'items-end text-right',
                    align === 'center' && 'items-center text-center',
                    align === 'left' && 'items-start text-left',
                    active && 'text-blue-900',
                )}
                aria-label={`Sort by ${label}${active ? `, ${direction === 'asc' ? 'ascending' : 'descending'}` : ''}`}
            >
                <span className="block w-full min-w-0 truncate">{label}</span>
                <span
                    className={cn(
                        'inline-flex items-center gap-0.5 rounded px-1 py-px',
                        direction === 'asc' && 'bg-emerald-50 text-emerald-700',
                        direction === 'desc' && 'bg-rose-50 text-rose-700',
                        !direction && 'text-blue-500 group-hover:text-blue-700',
                    )}
                >
                    <SortIcon className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" aria-hidden />
                    {direction ? (
                        <span className="text-[9px] font-bold uppercase tracking-wide">
                            {direction === 'asc' ? 'Asc' : 'Desc'}
                        </span>
                    ) : null}
                </span>
            </button>
        </InstantHoverTooltip>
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
        limits.maxWidth,
        Math.max(limits.minWidth, Math.floor(availableWidth * WINDOW_DEFAULT_WIDTH_RATIO)),
    );
    const height = Math.min(
        limits.maxHeight,
        Math.max(limits.minHeight, Math.floor(availableHeight * WINDOW_DEFAULT_HEIGHT_RATIO)),
    );
    return clampWindowRect({
        width,
        height,
        x: limits.leftBound + Math.floor((availableWidth - width) / 2),
        y: limits.topBound + Math.floor((availableHeight - height) / 2),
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

const SCREENING_FIELD_LABEL = 'mb-1.5 block text-[11px] font-medium text-gray-600';
const SCREENING_INPUT =
    'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-[13px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-400/40';
const SCREENING_TEXTAREA =
    'w-full resize-y rounded-[10px] border-0 bg-transparent px-3.5 py-3 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500/30 min-h-[120px]';
const EMBEDDED_SECONDARY_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';
const EMBEDDED_DELETE_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-600 shadow-sm transition hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';
const EMBEDDED_SAVE_BTN =
    'inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#6D28D9] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45';

export type ScreeningPanelFooterState = {
    status: SaveStatus;
    canSave: boolean;
    canEdit: boolean;
    canDelete: boolean;
    save: () => void;
    startEdit: () => void;
    clearWorksheet: () => void;
};

type CandidateScreeningPanelProps = {
    row: ScreeningOverviewRow | null;
    loading: boolean;
    error: string;
    stageChoices: InterviewStageChoice[];
    saving: boolean;
    saveError: string;
    dirty: boolean;
    onDetailChange: (patch: Partial<NonNullable<ScreeningOverviewRow['interview_detail']>>) => void;
    onWorksheetChange: (patch: Partial<ScreeningWorksheet>) => void;
    onSave: () => void | Promise<void>;
    onFooterStateChange?: (state: ScreeningPanelFooterState | null) => void;
};

function screeningHistoryPreview(
    detail: NonNullable<ScreeningOverviewRow['interview_detail']>,
    worksheet: ScreeningWorksheet,
): string {
    const parts: string[] = [];
    if (detail.interview_round) parts.push(detail.interview_round);
    if (detail.interview_status) parts.push(detail.interview_status);
    const header = parts.length > 0 ? parts.join(' · ') : 'Interview worksheet';
    const body = worksheet.questionsDocument.trim() || worksheet.candidateAnswer.trim() || worksheet.remarks.trim();
    return body ? `${header} — ${body}` : header;
}

function CandidateScreeningPanel(props: CandidateScreeningPanelProps) {
    return <CandidateScreeningPanelInner key={props.row?.candidate_id ?? 'none'} {...props} />;
}

function CandidateScreeningPanelInner({
    row,
    loading,
    error,
    stageChoices,
    saving,
    saveError,
    dirty,
    onDetailChange,
    onWorksheetChange,
    onSave,
    onFooterStateChange,
}: CandidateScreeningPanelProps) {
    const [screeningMode, setScreeningMode] = useState<'view' | 'edit'>('view');
    const questionsTextareaRef = useRef<HTMLTextAreaElement>(null);

    const detail = row?.interview_detail ?? emptyInterviewDetail();
    const worksheet = useMemo(
        () => (row ? rowToScreeningWorksheet(row.questions) : rowToScreeningWorksheet([])),
        [row],
    );
    const hasContent = row ? hasScreeningContent(row) : false;

    const handlePanelSave = useCallback(async () => {
        await onSave();
        setScreeningMode('view');
    }, [onSave]);

    const startEdit = useCallback(() => {
        setScreeningMode('edit');
        requestAnimationFrame(() => questionsTextareaRef.current?.focus());
    }, []);

    const clearWorksheet = useCallback(() => {
        if (!window.confirm('Clear this screening worksheet? Unsaved changes will be lost.')) return;
        onWorksheetChange({
            questionsDocument: '',
            candidateAnswer: '',
            rating: null,
            stage: '',
            remarks: '',
        });
        onDetailChange({ interview_round: '', interview_status: '' });
        setScreeningMode('view');
    }, [onDetailChange, onWorksheetChange]);

    const saveStatus: SaveStatus = saving ? 'saving' : dirty ? 'unsaved' : 'saved';
    const canSave = screeningMode === 'edit' && dirty && hasContent;
    const canEdit = hasContent && screeningMode === 'view';
    const canDelete = hasContent && screeningMode === 'view';

    const onSaveRef = useRef(handlePanelSave);
    const onFooterStateChangeRef = useRef(onFooterStateChange);

    useEffect(() => {
        onSaveRef.current = handlePanelSave;
        onFooterStateChangeRef.current = onFooterStateChange;
    }, [handlePanelSave, onFooterStateChange]);

    useEffect(() => {
        onFooterStateChangeRef.current?.({
            status: saveStatus,
            canSave,
            canEdit,
            canDelete,
            save: () => onSaveRef.current(),
            startEdit,
            clearWorksheet,
        });
    }, [canDelete, canEdit, canSave, clearWorksheet, saveStatus, startEdit]);

    const renderEmbeddedActions = () => (
        <div className="flex flex-wrap items-center justify-end gap-2">
            <button
                type="button"
                disabled={!canEdit || saving}
                onClick={startEdit}
                className={EMBEDDED_SECONDARY_BTN}
                aria-label="Edit screening worksheet"
            >
                <FileEdit className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Edit
            </button>
            <button
                type="button"
                disabled={!canDelete || saving}
                onClick={clearWorksheet}
                className={EMBEDDED_DELETE_BTN}
                aria-label="Clear screening worksheet"
            >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Delete
            </button>
            <button
                type="button"
                disabled={!canSave || saving}
                onClick={() => void handlePanelSave()}
                className={EMBEDDED_SAVE_BTN}
                aria-label="Save screening"
                aria-busy={saving || undefined}
            >
                {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                    <Save className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
                Save screening
            </button>
        </div>
    );

    const renderWorksheetEditor = () => (
        <div className="space-y-3 rounded-xl border border-purple-200 bg-white shadow-sm">
            <div className="space-y-4 px-3.5 pt-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block min-w-0">
                        <span className={SCREENING_FIELD_LABEL}>Interview Round</span>
                        <select
                            className={SCREENING_INPUT}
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
                    <label className="block min-w-0">
                        <span className={SCREENING_FIELD_LABEL}>Interview Status</span>
                        <select
                            className={SCREENING_INPUT}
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

                <label className="block">
                    <span className={SCREENING_FIELD_LABEL}>Screening Questions</span>
                    <div className="rounded-xl border border-gray-100 bg-white shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]">
                        <textarea
                            ref={questionsTextareaRef}
                            id={row ? `screening-questions-${row.candidate_id}` : undefined}
                            value={worksheet.questionsDocument}
                            onChange={(e) => onWorksheetChange({ questionsDocument: e.target.value })}
                            rows={6}
                            spellCheck
                            className={cn(SCREENING_TEXTAREA, 'min-h-[140px]')}
                        />
                    </div>
                </label>

                <label className="block">
                    <span className={SCREENING_FIELD_LABEL}>Candidate Answer</span>
                    <div className="rounded-xl border border-gray-100 bg-white shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]">
                        <textarea
                            value={worksheet.candidateAnswer}
                            onChange={(e) => onWorksheetChange({ candidateAnswer: e.target.value })}
                            placeholder="Record the candidate's responses during the interview…"
                            rows={5}
                            spellCheck
                            className={cn(SCREENING_TEXTAREA, 'min-h-[120px]')}
                        />
                    </div>
                </label>

                <div className="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
                    <label className="block min-w-0">
                        <span className={SCREENING_FIELD_LABEL}>Overall Rating</span>
                        <input
                            type="number"
                            min={1}
                            max={10}
                            value={worksheet.rating ?? ''}
                            placeholder="—"
                            onChange={(e) => {
                                const raw = e.target.value;
                                const n = raw === '' ? null : Number(raw);
                                onWorksheetChange({
                                    rating: n !== null && Number.isFinite(n) ? n : null,
                                });
                            }}
                            className={SCREENING_INPUT}
                        />
                    </label>
                    <label className="block min-w-0">
                        <span className={SCREENING_FIELD_LABEL}>Interview Stage</span>
                        <select
                            value={worksheet.stage}
                            onChange={(e) => onWorksheetChange({ stage: e.target.value })}
                            className={SCREENING_INPUT}
                        >
                            <option value="">— Select —</option>
                            {stageChoices.map((choice) => (
                                <option key={choice.value} value={choice.value}>
                                    {choice.label}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>

                <label className="block">
                    <span className={SCREENING_FIELD_LABEL}>Overall Remarks</span>
                    <div className="rounded-xl border border-gray-100 bg-white shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]">
                        <textarea
                            value={worksheet.remarks}
                            onChange={(e) => onWorksheetChange({ remarks: e.target.value })}
                            placeholder="Internal notes, follow-ups, or interviewer remarks for this interview…"
                            rows={3}
                            spellCheck
                            className={cn(SCREENING_TEXTAREA, 'min-h-[88px]')}
                        />
                    </div>
                </label>
            </div>

            <div className="px-3.5">{renderEmbeddedActions()}</div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-3">
                <span className="text-[11px] text-gray-500">Interview worksheet</span>
                <span className="text-[11px] text-gray-400">
                    {dirty ? 'Unsaved changes' : 'Ready to save'}
                </span>
            </div>
            {saveError ? (
                <p
                    className="mx-3.5 mb-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700"
                    role="alert"
                >
                    {saveError}
                </p>
            ) : null}
        </div>
    );

    const renderEmbeddedComposer = () => {
        if (screeningMode === 'edit') {
            return renderWorksheetEditor();
        }

        if (loading) return null;

        if (!hasContent) {
            return (
                <button
                    type="button"
                    onClick={startEdit}
                    className="w-full rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-3 text-left text-[12px] text-gray-500 transition hover:border-purple-200 hover:bg-purple-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                >
                    No screening worksheet yet.{' '}
                    <span className="font-semibold text-[#7C3AED]">Click here to create the first screening.</span>
                </button>
            );
        }

        return (
            <button
                type="button"
                onClick={startEdit}
                className="w-full rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-2.5 text-left text-[12px] text-gray-500 transition hover:border-purple-200 hover:bg-purple-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
            >
                <span className="font-semibold text-[#7C3AED]">Edit screening worksheet</span>
            </button>
        );
    };

    if (error) {
        return (
            <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700" role="alert">
                {error}
            </div>
        );
    }

    if (!row && !loading) {
        return (
            <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-4 py-3 text-[12px] text-gray-500">
                No screening data found for this candidate.
            </div>
        );
    }

    const historyPreview = screeningHistoryPreview(detail, worksheet);

    return (
        <div className="flex min-h-0 flex-col gap-3">
            <div>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h5 className="text-[12px] font-semibold uppercase tracking-wide text-gray-500">
                        Screening History
                    </h5>
                    {loading ? <span className="text-[11px] text-gray-400">Loading…</span> : null}
                </div>
                {hasContent && screeningMode === 'view' ? (
                    <div className="mb-3 grid gap-2">
                        <div
                            role="button"
                            tabIndex={0}
                            onClick={startEdit}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    startEdit();
                                }
                            }}
                            className="cursor-pointer rounded-lg border border-purple-300 bg-purple-50/70 px-3.5 py-2.5 text-left transition hover:border-purple-300 hover:bg-purple-50/70"
                        >
                            <p className="line-clamp-2 text-[13px] font-medium leading-6 text-gray-800">
                                {historyPreview}
                            </p>
                        </div>
                    </div>
                ) : null}
                {renderEmbeddedComposer()}
            </div>
            {screeningMode === 'view' ? renderEmbeddedActions() : null}
            {screeningMode === 'view' && saveError ? (
                <p
                    className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700"
                    role="alert"
                >
                    {saveError}
                </p>
            ) : null}
        </div>
    );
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
            screeningWorksheetHasContent(rowToScreeningWorksheet(row.questions)),
    );
}

function screeningWorksheetsEqual(a: ScreeningWorksheet, b: ScreeningWorksheet): boolean {
    return (
        a.questionsDocument === b.questionsDocument &&
        a.candidateAnswer === b.candidateAnswer &&
        a.remarks === b.remarks &&
        a.stage === b.stage &&
        a.rating === b.rating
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
    const draftWorksheet = rowToScreeningWorksheet(draft.questions);
    const savedWorksheet = rowToScreeningWorksheet(saved.questions);
    return !screeningWorksheetsEqual(draftWorksheet, savedWorksheet);
}

function linesToDraftText(lines: readonly string[]): string {
    return lines.join('\n');
}

function draftTextToLines(text: string): string[] {
    return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
}

function stripLeadingListBullet(line: string): string {
    return line.trim().replace(/^[•·\-*]\s*/, '');
}

type JobHeaderEditableNotesCardProps = {
    title: string;
    icon: typeof ClipboardList;
    lines: readonly string[];
    emptyTitle: string;
    emptyHint: string;
    saving: boolean;
    onSave: (lines: string[]) => Promise<void>;
};

function JobHeaderEditableNotesCard({
    title,
    icon: Icon,
    lines,
    emptyTitle,
    emptyHint,
    saving,
    onSave,
}: JobHeaderEditableNotesCardProps) {
    const serverText = useMemo(() => linesToDraftText(lines), [lines]);
    const [draft, setDraft] = useState(serverText);
    const [isEditing, setIsEditing] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        if (!isEditing) {
            setDraft(serverText);
        }
    }, [serverText, isEditing]);

    useEffect(() => {
        if (isEditing) {
            textareaRef.current?.focus();
        }
    }, [isEditing]);

    const isDirty = draft !== serverText;

    const handleCancel = () => {
        setDraft(serverText);
        setIsEditing(false);
    };

    const handleSave = async () => {
        try {
            await onSave(draftTextToLines(draft));
            setIsEditing(false);
        } catch {
            // Parent shows error toast; remain in edit mode.
        }
    };

    return (
        <div
            className={cn(
                'group relative flex w-[300px] shrink-0 flex-col overflow-hidden rounded-xl border bg-white p-4 shadow-sm transition-[border-color,box-shadow] duration-200',
                JOB_HEADER_NOTES_CARD_HEIGHT_CLASS,
                isEditing
                    ? 'border-purple-200 shadow-md'
                    : 'border-gray-200 hover:border-purple-200 hover:shadow-md',
            )}
            data-no-drag="true"
        >
            <div className={cn('-mx-4 -mt-4 mb-3 shrink-0 rounded-t-xl px-4 pb-2.5 pt-3', TABLE_HEADER_BG_CLASS, TABLE_HEADER_BORDER_CLASS)}>
                <div className="flex h-6 shrink-0 items-center gap-3 pr-8">
                    <Icon className="h-4 w-4 shrink-0 text-violet-600" aria-hidden />
                    <h3 className="text-[17px] font-semibold tracking-tight text-slate-900">{title}</h3>
                </div>
            </div>

            {!isEditing && (
                <button
                    type="button"
                    data-no-drag="true"
                    aria-label={`Edit ${title}`}
                    onClick={() => setIsEditing(true)}
                    onPointerDown={(event) => event.stopPropagation()}
                    className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-400 opacity-0 transition-opacity duration-200 hover:bg-purple-50 hover:text-purple-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500/30 group-hover:opacity-100"
                >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                </button>
            )}

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div
                    className={cn(
                        JOB_HEADER_NOTES_LIST_HEIGHT_CLASS,
                        'min-h-0 shrink-0',
                        JOB_HEADER_NOTES_LIST_SCROLL_CLASS,
                    )}
                    tabIndex={isEditing ? -1 : 0}
                    role="region"
                    aria-label={title}
                >
                    {isEditing ? (
                        <textarea
                            ref={textareaRef}
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            disabled={saving}
                            aria-label={title}
                            data-no-drag="true"
                            onPointerDown={(event) => event.stopPropagation()}
                            className="min-h-full w-full resize-none border-0 bg-transparent p-0 text-[15px] font-normal leading-relaxed text-gray-700 placeholder:text-gray-400 focus:outline-none focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-60"
                            placeholder="Enter one item per line…"
                        />
                    ) : lines.length > 0 ? (
                        <ul className="space-y-2 text-[15px] font-normal leading-relaxed text-gray-700">
                            {lines.map((line, index) => (
                                <li key={`${index}-${line}`} className="flex min-w-0 gap-1.5">
                                    <span className="shrink-0 select-none" aria-hidden="true">
                                        •
                                    </span>
                                    <span className="min-w-0 flex-1 break-words whitespace-normal">
                                        {stripLeadingListBullet(line)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <div className="space-y-1 text-[15px] leading-relaxed">
                            <p className="font-medium text-gray-500">{emptyTitle}</p>
                            <p className="text-sm text-gray-400">{emptyHint}</p>
                        </div>
                    )}
                </div>

                {isEditing && (
                    <div className="mt-3 flex shrink-0 justify-end gap-1.5 transition-opacity duration-200">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            disabled={saving}
                            data-no-drag="true"
                            onClick={handleCancel}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            className="h-7 gap-1 px-2.5 text-xs"
                            disabled={saving || !isDirty}
                            data-no-drag="true"
                            onClick={() => {
                                void handleSave();
                            }}
                        >
                            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                            Save
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
}

export function JobBestMatchesModal({ job, open, onClose, onPipelineChanged }: Props) {
    const [page, setPage] = useState(1);
    const candidateFilters = useCandidateListFilters(page, setPage);
    const {
        textDraft,
        setTextDraft,
        rangeFilters,
        updateRange,
        statusFilter,
        setStatusFilter,
        filtersPanelOpen,
        setFiltersPanelOpen,
        filterChips,
        removeFilterChip,
        clearAllFilters,
        resetFilters,
        applyPanelFilters,
        snapshotPanelFilters,
        emptyPanelDraft,
        listParams: candidateListParams,
        rangeFilterErrors,
        hasInvalidRangeFilters,
    } = candidateFilters;
    const [selectAllError, setSelectAllError] = useState('');
    const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
    const [selectingAllMatches, setSelectingAllMatches] = useState(false);
    const [isDownloadingResumes, setIsDownloadingResumes] = useState(false);
    const [shareFeedback, setShareFeedback] = useState<string | null>(null);
    const [showBulkEmailModal, setShowBulkEmailModal] = useState(false);
    const [showBulkWhatsAppModal, setShowBulkWhatsAppModal] = useState(false);
    const { data: whatsAppEnabled } = useWhatsAppEnabled();
    const [bulkEmailLaunch, setBulkEmailLaunch] = useState<BulkEmailLaunchConfig | null>(null);
    const [openingBulkEmail, setOpeningBulkEmail] = useState(false);
    const [showShortlistReport, setShowShortlistReport] = useState(false);
    const [shortlistReportModel, setShortlistReportModel] = useState<
        ReturnType<typeof buildShortlistStatusReportModel> | null
    >(null);
    const [openingShortlistReport, setOpeningShortlistReport] = useState(false);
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
    const dragCleanupRef = useRef<(() => void) | null>(null);
    const resizeRef = useRef<{
        pointerId: number;
        handle: ResizeHandle;
        startPointer: DragPosition;
        startRect: WindowRect;
    } | null>(null);
    const headerCheckboxRef = useRef<HTMLInputElement>(null);
    const selectedCandidateLabelsRef = useRef<Map<number, string>>(new Map());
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
    const [screeningFooterState, setScreeningFooterState] = useState<ScreeningPanelFooterState | null>(null);
    const screeningFooterStateRef = useRef<ScreeningPanelFooterState | null>(null);
    const saveScreeningRef = useRef<() => void>(() => {});
    const [removeConfirmCandidate, setRemoveConfirmCandidate] = useState<{ id: number; name: string } | null>(null);
    const [removingCandidateId, setRemovingCandidateId] = useState<number | null>(null);
    const [coordinatorOptions, setCoordinatorOptions] = useState<JobOwner[]>([]);
    const [coordinatorsLoading, setCoordinatorsLoading] = useState(false);
    const [statusFilters, setStatusFilters] = useState<string[]>([]);
    const [savingWorkspaceField, setSavingWorkspaceField] = useState<
        'activity_timeline' | 'next_actions' | null
    >(null);

    const jobIdNum = job?.id != null ? Number(job.id) : 0;
    const jobDetailQuery = useQuery({
        queryKey: ['jobs', 'detail', jobIdNum],
        enabled: open && Number.isFinite(jobIdNum) && jobIdNum > 0,
        queryFn: () => jobsService.getJob(jobIdNum),
        staleTime: 30_000,
    });

    const saveWorkspaceNotes = useCallback(
        async (field: 'activity_timeline' | 'next_actions', items: string[]) => {
            if (!Number.isFinite(jobIdNum) || jobIdNum <= 0) {
                return;
            }
            setSavingWorkspaceField(field);
            try {
                const updated = await jobsService.updateJob(jobIdNum, { [field]: items });
                queryClient.setQueryData(['jobs', 'detail', jobIdNum], updated);
                toast.success(
                    field === 'activity_timeline'
                        ? 'Activity timeline saved.'
                        : 'Next actions saved.',
                );
            } catch (err) {
                toast.error(getApiError(err) || 'Failed to save workspace notes.');
                throw err;
            } finally {
                setSavingWorkspaceField(null);
            }
        },
        [jobIdNum, queryClient],
    );

    const ordering = sort ? `${sort.direction === 'desc' ? '-' : ''}${sort.key}` : undefined;
    const handleStatusFiltersChange = useCallback(
        (values: string[]) => {
            setStatusFilters(values);
            setPage(1);
        },
        [setPage],
    );
    const bestMatchListParams = useMemo(() => {
        const base = withBestMatchJobParams(candidateListParams, jobIdNum, ordering);
        const { status: _ignoredStatus, ...rest } = base;
        const status = statusFiltersToParam(statusFilters);
        return status ? { ...rest, status } : rest;
    }, [candidateListParams, jobIdNum, ordering, statusFilters]);
    const modalFilterChips = useMemo(() => {
        const chips = filterChips.filter((chip) => chip.id !== 'status');
        const statusLabel = shortlistStatusFilterChipLabel(statusFilters);
        if (statusLabel) {
            chips.push({ id: 'status', label: `Status: ${statusLabel}` });
        }
        return chips;
    }, [filterChips, statusFilters]);
    const modalActiveFilterCount = modalFilterChips.length;
    const modalRemoveFilterChip = useCallback(
        (chipId: string) => {
            if (chipId === 'status') {
                setStatusFilters([]);
                setPage(1);
                return;
            }
            removeFilterChip(chipId);
        },
        [removeFilterChip, setPage],
    );
    const modalClearAllFilters = useCallback(() => {
        setStatusFilters([]);
        clearAllFilters();
    }, [clearAllFilters]);
    const bestMatchQueryKey = candidateKeys.bestMatch(jobIdNum, bestMatchListParams);
    const listQuery = useQuery({
        queryKey: bestMatchQueryKey,
        enabled: open && Number.isFinite(jobIdNum) && jobIdNum > 0,
        queryFn: async ({ signal }) => {
            const res = await candidateService.getCandidates(bestMatchListParams, { signal });
            return parseListResponse(res);
        },
    });

    const candidates = listQuery.data?.rows ?? [];
    const candidateIds = useMemo(
        () =>
            candidates
                .map((candidate) => candidateNumericId(candidate))
                .filter((id): id is number => id !== null),
        [candidates],
    );
    const { previewById: candidateNotesPreviewById, isLoading: candidateNotesPreviewLoading } =
        useBulkNotesPreview('candidate', candidateIds);
    const totalCount = listQuery.data?.count ?? 0;
    const loading = listQuery.isLoading || listQuery.isFetching;
    const listFetchError =
        listQuery.isError && listQuery.error ? getApiError(listQuery.error) || 'Failed to load candidates.' : '';
    const error = listFetchError || selectAllError;

    const handleCoordinatorUpdated = useCallback(
        (candidateId: number, coordinator: JobOwner | null) => {
            queryClient.setQueryData<{ rows: Candidate[]; count: number } | undefined>(
                bestMatchQueryKey,
                (current) => {
                    if (!current) return current;
                    return {
                        ...current,
                        rows: patchCandidateCoordinatorInList(current.rows, candidateId, coordinator),
                    };
                },
            );
            setBulkEmailLaunch((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    recipients: prev.recipients.map((recipient) =>
                        recipient.id === candidateId
                            ? {
                                  ...recipient,
                                  candidate_coordinator: coordinator,
                                  candidate_coordinator_id: coordinator?.id ?? null,
                              }
                            : recipient,
                    ),
                };
            });
            void invalidateCandidatePipelineCaches(queryClient, { jobId: jobIdNum });
            onPipelineChanged?.();
        },
        [bestMatchQueryKey, jobIdNum, onPipelineChanged, queryClient],
    );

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
            dragCleanupRef.current?.();
            dragCleanupRef.current = null;
            resizeRef.current = null;
            setSelectedIds(new Set());
            setPage(1);
            setSelectingAllMatches(false);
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
            setRemoveConfirmCandidate(null);
            setRemovingCandidateId(null);
            setStatusFilters([]);
            resetFilters();
            return;
        }
        setWindowRect(initialWindowRect());
        setIsDragging(false);
        setIsResizing(false);
        dragCleanupRef.current?.();
        dragCleanupRef.current = null;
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
        setStatusFilters([]);
        resetFilters();
    }, [open, job?.id, resetFilters]);

    useEffect(() => {
        if (!open) return;
        const controller = new AbortController();
        setCoordinatorsLoading(true);
        void (async () => {
            try {
                const members = await companiesService.getMembers({ signal: controller.signal });
                if (controller.signal.aborted) return;
                setCoordinatorOptions(companyMembersToCoordinatorOptions(members));
            } catch (error) {
                if (controller.signal.aborted || isAbortError(error)) return;
                setCoordinatorOptions([]);
                toast.error(getApiError(error) || 'Failed to load coordinators.');
            } finally {
                if (!controller.signal.aborted) setCoordinatorsLoading(false);
            }
        })();
        return () => controller.abort();
    }, [open]);

    const handleNotesFooterStateChange = useCallback((state: NotesPanelFooterState | null) => {
        notesFooterStateRef.current = state;
        setNotesFooterState(state);
    }, []);

    const handleScreeningFooterStateChange = useCallback((state: ScreeningPanelFooterState | null) => {
        screeningFooterStateRef.current = state;
        setScreeningFooterState((prev) => {
            if (!state) return null;
            if (
                prev &&
                prev.status === state.status &&
                prev.canSave === state.canSave &&
                prev.canEdit === state.canEdit &&
                prev.canDelete === state.canDelete
            ) {
                return prev;
            }
            return state;
        });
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
                        if (blockInvalidPhoneSave(payload.phone, toast.error)) {
                            return;
                        }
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
                        if (blockInvalidExpectedJoiningSave(payload.expected_joining, toast.error)) {
                            return;
                        }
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
                if (Number.isFinite(jobIdNum) && jobIdNum > 0) {
                    payload.pipeline_job_id = jobIdNum;
                }
                await patchCandidate.mutateAsync({ id: candidate.id, data: payload });
                cancelInlineEdit();
                onPipelineChanged?.();
            } catch {
                // usePatchCandidate shows toast on error
            } finally {
                setInlineSavingCellKey(null);
            }
        },
        [cancelInlineEdit, inlineDraft, inlineEditingCell, jobIdNum, onPipelineChanged, patchCandidate],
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
                if (showShortlistReport) {
                    event.preventDefault();
                    setShowShortlistReport(false);
                    window.setTimeout(() => setShortlistReportModel(null), 180);
                    return;
                }
                if (showBulkEmailModal || showBulkWhatsAppModal) {
                    event.preventDefault();
                    return;
                }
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
                    screeningFooterStateRef.current?.save();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [expandedCandidateId, expandedDetailTab, onClose, open, showBulkEmailModal, showBulkWhatsAppModal, showShortlistReport]);

    useEffect(() => {
        setExpandedCandidateId(null);
        setExpandedDetailTab('screening');
        setDraftsByCandidate({});
        setPanelSaveError('');
        setPanelSaveMessage('');
        setNotesFooterState(null);
        notesFooterStateRef.current = null;
        setScreeningFooterState(null);
        screeningFooterStateRef.current = null;
    }, [page, ordering]);

    useEffect(() => {
        if (expandedDetailTab !== 'notes') {
            setNotesFooterState(null);
            notesFooterStateRef.current = null;
        }
        if (expandedDetailTab !== 'screening') {
            setScreeningFooterState(null);
            screeningFooterStateRef.current = null;
        }
    }, [expandedDetailTab, expandedCandidateId]);

    const toggleSort = useCallback((key: SortKey) => {
        setPage(1);
        setSort((prev) => {
            if (key === 'current_location') {
                if (!prev || prev.key !== key) return { key, direction: 'asc' };
                return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
            }
            if (!prev || prev.key !== key) return { key, direction: 'desc' };
            if (prev.direction === 'desc') return { key, direction: 'asc' };
            return null;
        });
    }, []);

    useEffect(() => {
        return () => {
            dragCleanupRef.current?.();
            dragCleanupRef.current = null;
        };
    }, []);

    const handleHeaderPointerDown = useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-no-drag="true"], button, a, input, select, textarea, [role="button"]')) {
                return;
            }

            event.preventDefault();
            dragCleanupRef.current?.();

            const startX = event.clientX;
            const startY = event.clientY;
            const startRect = windowRect;

            setIsDragging(true);
            const previousUserSelect = document.body.style.userSelect;
            document.body.style.userSelect = 'none';

            const onPointerMove = (moveEvent: PointerEvent) => {
                moveEvent.preventDefault();
                setWindowRect(
                    clampWindowRect({
                        ...startRect,
                        x: startRect.x + moveEvent.clientX - startX,
                        y: startRect.y + moveEvent.clientY - startY,
                    }),
                );
            };

            const stopDragging = () => {
                setIsDragging(false);
                document.body.style.userSelect = previousUserSelect;
                window.removeEventListener('pointermove', onPointerMove);
                window.removeEventListener('pointerup', stopDragging);
                window.removeEventListener('pointercancel', stopDragging);
                dragCleanupRef.current = null;
            };

            dragCleanupRef.current = stopDragging;
            window.addEventListener('pointermove', onPointerMove);
            window.addEventListener('pointerup', stopDragging);
            window.addEventListener('pointercancel', stopDragging);
        },
        [windowRect],
    );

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

    const updateExpandedWorksheet = useCallback(
        (patch: Partial<ScreeningWorksheet>) => {
            if (expandedCandidateId === null) return;
            setDraftsByCandidate((prev) => {
                const row = prev[expandedCandidateId];
                if (!row) return prev;
                const current = rowToScreeningWorksheet(row.questions);
                const nextWorksheet = { ...current, ...patch };
                const questions = screeningWorksheetToQuestions(nextWorksheet, row.questions);
                return {
                    ...prev,
                    [expandedCandidateId]: {
                        ...row,
                        questions,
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
        const worksheet = rowToScreeningWorksheet(row.questions);
        const normalizedWorksheet: ScreeningWorksheet = {
            ...worksheet,
            questionsDocument: worksheet.questionsDocument.trim(),
            candidateAnswer: worksheet.candidateAnswer.trim(),
            remarks: worksheet.remarks.trim(),
            stage: worksheet.stage.trim(),
        };
        const questions = screeningWorksheetToQuestions(normalizedWorksheet, row.questions);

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
        screeningFooterStateRef.current?.save();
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
                    ...bestMatchListParams,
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
    }, [bestMatchListParams, job?.id, totalCount, selectedIds]);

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

    const downloadSelectedResumes = useCallback(async () => {
        if (selectedIds.size === 0 || isDownloadingResumes) return;
        setIsDownloadingResumes(true);
        try {
            await downloadCandidateResumes(selectedIds);
        } catch (err) {
            toast.error(getApiError(err) || 'Could not download selected resumes.');
        } finally {
            setIsDownloadingResumes(false);
        }
    }, [isDownloadingResumes, selectedIds]);

    const openShortlistReport = useCallback(async () => {
        if (!job || totalCount === 0 || openingShortlistReport) return;

        setOpeningShortlistReport(true);
        try {
            const { candidates: reportCandidates, selectionMode } = await resolveShortlistReportCandidates({
                selectedIds,
                visibleCandidates: candidates,
                totalCount,
                listParams: bestMatchListParams,
                pageSize: PAGE_SIZE,
            });
            if (reportCandidates.length === 0) {
                toast.error('No candidates available for report.');
                return;
            }
            const displayJob = jobDetailQuery.data ?? job;
            const model = buildShortlistStatusReportModel({
                job: displayJob,
                candidates: reportCandidates,
                selectionMode,
                selectedCount: selectionMode === 'selected' ? selectedIds.size : null,
            });
            setShortlistReportModel(model);
            setShowShortlistReport(true);
        } catch (err) {
            toast.error(getApiError(err) || 'Could not generate shortlist report.');
        } finally {
            setOpeningShortlistReport(false);
        }
    }, [
        bestMatchListParams,
        candidates,
        job,
        jobDetailQuery.data,
        jobIdNum,
        openingShortlistReport,
        selectedIds,
        totalCount,
    ]);

    const openBulkEmailForShortlist = useCallback(
        async (includeAllWhenUnselected = false) => {
            if (!job) return;
            if (!includeAllWhenUnselected && selectedIds.size === 0) return;

            setOpeningBulkEmail(true);
            try {
                const { candidates: emailCandidates } = await resolveShortlistReportCandidates({
                    selectedIds,
                    visibleCandidates: candidates,
                    totalCount,
                    listParams: bestMatchListParams,
                    pageSize: PAGE_SIZE,
                });
                const jobContext = buildJobContextFromJob(jobDetailQuery.data ?? job);
                const launch = createLaunchConfig(
                    recipientInputsFromCandidates(emailCandidates, jobContext),
                    'shortlisted',
                    jobContext,
                );
                setBulkEmailLaunch(launch);
                setShowBulkEmailModal(true);
            } catch (err) {
                toast.error(getApiError(err) || 'Could not prepare bulk email recipients.');
            } finally {
                setOpeningBulkEmail(false);
            }
        },
        [bestMatchListParams, candidates, job, jobDetailQuery.data, selectedIds, totalCount],
    );

    const openSendChannel = useCallback(
        async (channel: 'Email' | 'WhatsApp') => {
            if (!job || selectedIds.size === 0) return;

            if (channel === 'WhatsApp') {
                if (whatsAppEnabled) {
                    setShowBulkWhatsAppModal(true);
                } else {
                    toast('WhatsApp send functionality will be implemented in a future release.');
                }
                return;
            }

            await openBulkEmailForShortlist(false);
        },
        [job, openBulkEmailForShortlist, selectedIds.size, whatsAppEnabled],
    );

    if (!open || !job) return null;

    const displayJob = jobDetailQuery.data ?? job;
    const activityTimelineLines = displayJob.activity_timeline ?? [];
    const nextActionLines = displayJob.next_actions ?? [];
    const title = formatJobTitle(
        displayJob.client_job_designation ?? displayJob.industry_designation ?? 'Job',
    );
    const jobOwnerDisplay = getJobOwnerDisplayFromJob(displayJob);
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
    } else if (screeningFooterActive && screeningFooterState) {
        footerSaveStatus = screeningFooterState.status;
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

    const footerSecondaryActions = undefined;

    const footerPrimaryAction = undefined;

    const showFooterStatus = Boolean(
        (notesFooterActive && notesFooterState) || (screeningFooterActive && screeningFooterState),
    );

    return (
        <div
            className="fixed inset-y-0 left-0 right-0 z-[70] flex items-stretch justify-stretch overflow-hidden bg-black/35 p-0 lg:left-[10.5rem] lg:bg-transparent"
            onClick={() => {
                if (!showBulkEmailModal) onClose();
            }}
        >
            <div
                ref={modalRef}
                className={`fixed flex flex-col overflow-hidden rounded-xl border border-gray-100 bg-white shadow-2xl shadow-black/20 ${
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
                    className={`shrink-0 touch-none select-none border-b border-gray-100 px-3 py-3 sm:px-4 sm:py-4 ${
                        isDragging ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                    onPointerDown={handleHeaderPointerDown}
                >
                    <div className="relative flex flex-col lg:pr-[9rem]">
                        <div className="absolute right-0 top-0 z-10 hidden items-center gap-2 lg:flex">
                            {displayJob.jd_description && (
                                <span data-no-drag="true">
                                    <DocumentOpenButton
                                        href={displayJob.jd_description}
                                        savedHref={displayJob.jd_description}
                                        previewFetchHref={API_ROUTES.jobs.jdFile(displayJob.id)}
                                        prepareDownloadInPreviewTab
                                        title="Open job description"
                                        resourceName="job description"
                                        unavailableTitle="Job description unavailable"
                                        onUnavailable={(message) => toast.error(message)}
                                        className="h-6 gap-1 rounded-md border border-purple-200 bg-purple-50 px-2 text-[11px] font-semibold text-purple-700 hover:bg-purple-100"
                                    >
                                        <FileText className="h-3.5 w-3.5" aria-hidden />
                                        <span>View JD</span>
                                    </DocumentOpenButton>
                                </span>
                            )}
                            <button
                                type="button"
                                data-no-drag="true"
                                onClick={onClose}
                                className="rounded-xl border border-gray-200 bg-white p-2.5 text-gray-400 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-700"
                                aria-label="Close"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[auto_auto] lg:items-start lg:gap-x-4 lg:gap-y-1.5">
                            <div className="flex items-start justify-between gap-4 lg:col-start-1 lg:row-start-1">
                                <p className="min-w-0 text-xs font-bold uppercase tracking-[0.16em] text-purple-700">
                                    Short Listed Candidates
                                </p>
                                <div className="flex shrink-0 items-center gap-2 lg:hidden">
                                    {displayJob.jd_description && (
                                        <span data-no-drag="true">
                                            <DocumentOpenButton
                                                href={displayJob.jd_description}
                                                savedHref={displayJob.jd_description}
                                                previewFetchHref={API_ROUTES.jobs.jdFile(displayJob.id)}
                                                prepareDownloadInPreviewTab
                                                title="Open job description"
                                                resourceName="job description"
                                                unavailableTitle="Job description unavailable"
                                                onUnavailable={(message) => toast.error(message)}
                                                className="h-6 gap-1 rounded-md border border-purple-200 bg-purple-50 px-2 text-[11px] font-semibold text-purple-700 hover:bg-purple-100"
                                            >
                                                <FileText className="h-3.5 w-3.5" aria-hidden />
                                                <span>View JD</span>
                                            </DocumentOpenButton>
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        data-no-drag="true"
                                        onClick={onClose}
                                        className="rounded-xl border border-gray-200 bg-white p-2.5 text-gray-400 shadow-sm transition-colors hover:bg-gray-50 hover:text-gray-700"
                                        aria-label="Close"
                                    >
                                        <X className="h-5 w-5" />
                                    </button>
                                </div>
                            </div>

                            <div className="min-w-0 lg:col-start-1 lg:row-start-2">
                                <div className="mt-1.5 lg:mt-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h2 id="best-matches-title" className="min-w-0 text-[26px] font-semibold leading-tight text-gray-900">
                                            {title}
                                        </h2>
                                        <span className="inline-flex items-center rounded-full bg-purple-50 px-2.5 py-1 text-[11px] font-semibold capitalize text-purple-700 ring-1 ring-inset ring-purple-100">
                                            {(displayJob.status ?? 'open').replace(/_/g, ' ')}
                                        </span>
                                    </div>
                                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-500">
                                        <span className="inline-flex items-center gap-1.5">
                                            <Building2 className="h-3.5 w-3.5 text-gray-400" aria-hidden />
                                            <span className="font-medium text-gray-700">
                                                {displayJob.lead?.company_name?.trim() || 'Company'}
                                            </span>
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <MapPin className="h-3.5 w-3.5 text-gray-400" aria-hidden />
                                            <span>{displayValue(displayJob.job_location)}</span>
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <CalendarDays className="h-3.5 w-3.5 text-gray-400" aria-hidden />
                                            <span>Posted on {formatDate(displayJob.created_at)}</span>
                                        </span>
                                    </div>
                                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3">
                                        <div className="inline-flex min-w-[140px] items-start gap-2">
                                            <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
                                            <div className="min-w-0">
                                                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                                                    Recruiter
                                                </p>
                                                <p className="mt-0.5 text-sm font-semibold text-gray-900">
                                                    {jobOwnerDisplay.isUnassigned
                                                        ? 'Unassigned'
                                                        : jobOwnerDisplay.nameLabel}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="inline-flex min-w-[180px] items-start gap-2">
                                            <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
                                            <div className="min-w-0">
                                                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                                                    Email
                                                </p>
                                                <p className="mt-0.5 break-all text-sm font-medium text-gray-700">
                                                    {jobOwnerDisplay.email ?? '—'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="flex shrink-0 flex-col gap-6 sm:flex-row sm:items-stretch lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-start">
                                <JobHeaderEditableNotesCard
                                    title="Activity Timeline"
                                    icon={History}
                                    lines={activityTimelineLines}
                                    emptyTitle="No activity yet."
                                    emptyHint="Click Edit to add notes."
                                    saving={savingWorkspaceField === 'activity_timeline'}
                                    onSave={(items) => saveWorkspaceNotes('activity_timeline', items)}
                                />
                                <JobHeaderEditableNotesCard
                                    title="Next Actions"
                                    icon={ClipboardList}
                                    lines={nextActionLines}
                                    emptyTitle="No actions yet."
                                    emptyHint="Click Edit to add notes."
                                    saving={savingWorkspaceField === 'next_actions'}
                                    onSave={(items) => saveWorkspaceNotes('next_actions', items)}
                                />
                            </div>
                        </div>
                    </div>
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

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <CandidatesListFilterToolbar
                        compact
                        filterPanelLayout="popover"
                        boundaryRef={modalRef}
                        repositionKey={`${windowRect.x}-${windowRect.y}-${windowRect.width}-${windowRect.height}`}
                        panelId="short-listed-filter-panel"
                        showFilterButton={false}
                        textDraft={textDraft}
                        setTextDraft={setTextDraft}
                        rangeFilters={rangeFilters}
                        updateRange={updateRange}
                        rangeFilterErrors={rangeFilterErrors}
                        hasInvalidRangeFilters={hasInvalidRangeFilters}
                        statusFilter={statusFilter}
                        onStatusChange={setStatusFilter}
                        filtersPanelOpen={filtersPanelOpen}
                        setFiltersPanelOpen={setFiltersPanelOpen}
                        filterChips={modalFilterChips}
                        activeFilterCount={modalActiveFilterCount}
                        removeFilterChip={modalRemoveFilterChip}
                        clearAllFilters={modalClearAllFilters}
                        applyPanelFilters={applyPanelFilters}
                        snapshotPanelFilters={snapshotPanelFilters}
                        emptyPanelDraft={emptyPanelDraft}
                        rangeStart={showingFrom}
                        rangeEnd={showingTo}
                        totalCount={totalCount}
                        className="min-h-0 flex-1"
                    >
                    {error && (
                        <div className="mx-3 mb-2 shrink-0 rounded-lg border border-red-100 bg-red-50 px-3 py-1.5 text-xs text-red-700 sm:mx-4">
                            {error}
                        </div>
                    )}
                    {totalCount > 0 && (
                        <div className="mx-3 mb-2 shrink-0 sm:mx-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/80 px-2 py-1.5 text-[11px] text-gray-600">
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
                                            <SendChannelMenu
                                                disabled={loading || selectingAllMatches}
                                                emailDisabled={openingBulkEmail}
                                                onEmail={() => void openSendChannel('Email')}
                                                onWhatsApp={() => void openSendChannel('WhatsApp')}
                                            />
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
                                            <Button
                                                type="button"
                                                variant="primary"
                                                size="sm"
                                                disabled={loading || selectingAllMatches || isDownloadingResumes}
                                                onClick={() => void downloadSelectedResumes()}
                                                className="h-auto gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-60"
                                                aria-label="Download selected resumes"
                                            >
                                                {isDownloadingResumes ? (
                                                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
                                                ) : (
                                                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                                )}
                                                Download Resumes
                                            </Button>
                                        </>
                                    )}
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={
                                            loading ||
                                            selectingAllMatches ||
                                            isDownloadingResumes ||
                                            openingShortlistReport
                                        }
                                        className="h-7 gap-1.5 text-xs font-semibold text-gray-900 hover:text-gray-900"
                                        aria-label="Open shortlist status report"
                                        onClick={() => void openShortlistReport()}
                                    >
                                        {openingShortlistReport ? (
                                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                                        ) : (
                                            <BarChart2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        )}
                                        Report
                                    </Button>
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
                                        variant="outline"
                                        size="sm"
                                        disabled={selectedIds.size === 0 || isDownloadingResumes}
                                        onClick={clearSelection}
                                        className="h-auto rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 transition hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                        Clear Selection
                                    </Button>
                                </div>
                            </div>
                            {shareFeedback && (
                                <p className="mt-1 text-[11px] text-emerald-700" role="status">
                                    {shareFeedback}
                                </p>
                            )}
                        </div>
                    )}
                    {listQuery.isLoading && candidates.length === 0 ? (
                        <div className="flex flex-1 items-center justify-center text-gray-500">
                            <Loader2 className="h-8 w-8 animate-spin" />
                        </div>
                    ) : !listQuery.isError && candidates.length === 0 ? (
                        <p className="flex flex-1 items-center justify-center text-sm text-gray-500">No matching candidates in your pool.</p>
                    ) : (
                        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-0.5 pb-2">
                        <table className={BEST_MATCH_TABLE}>
                            <BestMatchColGroup />
                            <thead className={cn(TABLE_HEADER_CLASS, 'z-20')}>
                                <tr className={cn('h-12', TABLE_HEADER_BORDER_CLASS)}>
                                    <th className={cn(BEST_MATCH_TH_COMPACT, 'text-center')}>
                                        <span className="sr-only">Expand</span>
                                    </th>
                                    <th className={cn(BEST_MATCH_TH_COMPACT, 'text-center')}>
                                        <input
                                            ref={headerCheckboxRef}
                                            type="checkbox"
                                            checked={allOnPageSelected}
                                            onChange={togglePageSelection}
                                            disabled={loading || pageIds.length === 0}
                                            className="h-3.5 w-3.5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                                            aria-label="Select all on this page"
                                        />
                                    </th>
                                    <th className={BEST_MATCH_TH_NAME}>
                                        <span className="block w-full min-w-0 truncate text-left" title="Name">
                                            Name
                                        </span>
                                    </th>
                                    <th className={BEST_MATCH_TH}><PlainHeaderLabel label="Phone" /></th>
                                    <th className={BEST_MATCH_TH}>
                                        <ColumnFilterPopover
                                            title="Status"
                                            options={SHORTLIST_STATUS_COLUMN_FILTER_OPTIONS}
                                            selectedValues={statusFilters}
                                            onChange={handleStatusFiltersChange}
                                            multiSelect
                                            searchable
                                            align="center"
                                            panelId="short-listed-status-filter"
                                            searchPlaceholder="Search status…"
                                        />
                                    </th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <PlainHeaderLabel label="Candidate coordinator" />
                                    </th>
                                    <th className={BEST_MATCH_TH}><PlainHeaderLabel label="ATS" /></th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}><PlainHeaderLabel label="Title" /></th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <SortHeader label="Exp. salary" sortKey="expected_ctc" sort={sort} onSort={toggleSort} align="center" />
                                    </th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <SortHeader label="Expected Joining" sortKey="expected_joining" sort={sort} onSort={toggleSort} align="center" />
                                    </th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <SortHeader label="Current CTC" sortKey="current_ctc" sort={sort} onSort={toggleSort} align="center" />
                                    </th>
                                    <th className={BEST_MATCH_TH}>
                                        <SortHeader label="Notice" sortKey="notice_period" sort={sort} onSort={toggleSort} align="center" />
                                    </th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <PlainHeaderLabel label="Designation" />
                                    </th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <SortHeader
                                            label="Location"
                                            sortKey="current_location"
                                            sort={sort}
                                            onSort={toggleSort}
                                            align="center"
                                            alphabetical
                                        />
                                    </th>
                                    <th className={BEST_MATCH_TH}>
                                        <SortHeader label="Yrs" sortKey="years_of_experience" sort={sort} onSort={toggleSort} align="center" />
                                    </th>
                                    <th className={BEST_MATCH_TH}>
                                        <span className="inline-flex items-center justify-center gap-0.5">
                                            Notes
                                            <span title="Latest candidate note preview">
                                                <Info className="h-3 w-3 shrink-0 text-slate-400" aria-hidden />
                                            </span>
                                        </span>
                                    </th>
                                    <th className={BEST_MATCH_TH}><PlainHeaderLabel label="Resume" /></th>
                                    <th className={cn(BEST_MATCH_TH, 'normal-case')}>
                                        <SortHeader label="Updated" sortKey="updated_at" sort={sort} onSort={toggleSort} align="center" />
                                    </th>
                                    <th className={BEST_MATCH_TH}><PlainHeaderLabel label="Actions" /></th>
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
                                                <td className={cn(BEST_MATCH_TD_COMPACT, 'text-center bg-white group-hover:bg-purple-50')}>
                                                    {nid !== null ? (
                                                        <button
                                                            type="button"
                                                            className="inline-flex h-5 w-5 items-center justify-center rounded text-gray-400 hover:bg-purple-50 hover:text-purple-700 focus:outline-none focus:ring-2 focus:ring-purple-400"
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
                                            <td className={cn(BEST_MATCH_TD_COMPACT, 'text-center bg-white group-hover:bg-purple-50')}>
                                                {nid !== null ? (
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                            onChange={() => toggleSelection(nid)}
                                                        disabled={loading}
                                                        className="h-3.5 w-3.5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                                                        aria-label={`Select ${c.full_name || 'candidate'}`}
                                                        onClick={(e) => e.stopPropagation()}
                                                    />
                                                ) : (
                                                    <span className="text-gray-300">—</span>
                                                )}
                                            </td>
                                            <td
                                                className={cn(
                                                    BEST_MATCH_TD_NAME,
                                                    'group-hover:bg-purple-50',
                                                    isAnyInlineEditing && 'bg-purple-50',
                                                )}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <div className="flex min-w-0 flex-col gap-0.5">
                                                    <div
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
                                                                className={cn(BEST_MATCH_TD_NAME_LINE, 'text-purple-700 hover:underline')}
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {c.full_name || '—'}
                                                            </Link>
                                                        )}
                                                    </div>
                                                    <div
                                                        title={c.primary_email || ''}
                                                        onDoubleClick={(e) => {
                                                            e.stopPropagation();
                                                            startInlineEdit(c, 'primary_email');
                                                        }}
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
                                                            <TextOverflowTooltip
                                                                text={c.primary_email || ''}
                                                                className={BEST_MATCH_TD_EMAIL_LINE}
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_PHONE, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                    <span className="block truncate">{c.phone || '—'}</span>
                                                )}
                                            </td>
                                            <td className={cn(BEST_MATCH_TD_STATUS, 'group-hover:bg-purple-50')} onClick={(e) => e.stopPropagation()}>
                                                <CandidateStatusSelect
                                                    candidateId={c.id}
                                                    status={c.status || 'new'}
                                                    shortlistJobId={jobIdNum}
                                                    pipelineJobId={jobIdNum}
                                                    onPipelineChanged={onPipelineChanged}
                                                    excludeStatusValues={SHORTLIST_EXCLUDED_CANDIDATE_STATUS_VALUES}
                                                    className="w-full min-w-0 [&>button]:h-10 [&>button]:px-2 [&>button]:text-[13px] [&_span]:text-[13px]"
                                                />
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_TRUNC, 'group-hover:bg-purple-50')}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <CandidateJobCoordinatorSelect
                                                    candidateId={c.id}
                                                    jobId={jobIdNum}
                                                    coordinator={c.candidate_coordinator ?? null}
                                                    coordinatorOptions={coordinatorOptions}
                                                    coordinatorsLoading={coordinatorsLoading}
                                                    disabled={loading || selectingAllMatches}
                                                    onUpdated={handleCoordinatorUpdated}
                                                />
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_NUMERIC, 'group-hover:bg-purple-50')}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <InstantHoverTooltip
                                                    content={
                                                        buildAtsTooltipContent(c.job_ats_feedback, {
                                                            candidateName: c.full_name,
                                                            fallbackScore:
                                                                c.job_ats_score != null &&
                                                                c.job_ats_score !== ''
                                                                    ? formatJobAtsScore(c.job_ats_score)
                                                                    : undefined,
                                                        }) ??
                                                        (c.job_ats_score != null && c.job_ats_score !== ''
                                                            ? `ATS match score: ${formatJobAtsScore(c.job_ats_score)}`
                                                            : 'No ATS score for this job yet')
                                                    }
                                                    className="flex w-full justify-center"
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
                                                className={cn(BEST_MATCH_TD_TRUNC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                    <TextOverflowTooltip text={c.current_title || ''} />
                                                )}
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_NUMERIC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                className={cn(BEST_MATCH_TD_NUMERIC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                            min={todayDateInputValue()}
                                                            value={inlineDraft.expected_joining}
                                                            onChange={(e) => updateInlineDraft('expected_joining', e.target.value)}
                                                            onKeyDown={(e) => void handleInlineKeyDown(e, c)}
                                                            className={BEST_MATCH_INLINE_INPUT}
                                                        />
                                                        {renderInlineEditControls(c, 'expected_joining')}
                                                    </div>
                                                ) : (
                                                    <TextOverflowTooltip text={formatDate(c.expected_joining_date ?? c.expected_joining)} />
                                                )}
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_NUMERIC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                className={cn(BEST_MATCH_TD_NUMERIC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                    <TextOverflowTooltip text={c.notice_period || ''} />
                                                )}
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_TRUNC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                    <TextOverflowTooltip text={c.current_designation || ''} />
                                                )}
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_TRUNC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                    <TextOverflowTooltip text={c.current_location || ''} />
                                                )}
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_NUMERIC, BEST_MATCH_EDITABLE_CELL, 'group-hover:bg-purple-50')}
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
                                                className={cn(BEST_MATCH_TD, 'bg-slate-50/40 text-center group-hover:bg-purple-50')}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <BestMatchNotesCell
                                                    candidateId={c.id}
                                                    candidateName={c.full_name}
                                                    preview={candidateNotesPreviewById.get(String(c.id)) ?? ''}
                                                    isLoading={candidateNotesPreviewLoading}
                                                    isNotesExpanded={isExpanded && expandedDetailTab === 'notes'}
                                                    onOpenNotes={
                                                        nid !== null
                                                            ? () => toggleExpandedCandidate(nid, 'notes')
                                                            : undefined
                                                    }
                                                />
                                            </td>
                                            <td className={cn(BEST_MATCH_TD, 'text-center group-hover:bg-purple-50')} onClick={(e) => e.stopPropagation()}>
                                                <DocumentOpenButton
                                                    href={c.resume}
                                                    savedHref={c.resume}
                                                    previewFetchHref={
                                                        c.id != null
                                                            ? API_ROUTES.candidates.resumeFile(c.id)
                                                            : undefined
                                                    }
                                                    resourceName="resume"
                                                    title="View Resume"
                                                    unavailableTitle="Resume unavailable"
                                                    onUnavailable={(message) => toast.error(message)}
                                                >
                                                    <FileText className="h-4 w-4" aria-hidden />
                                                </DocumentOpenButton>
                                            </td>
                                            <td
                                                className={cn(BEST_MATCH_TD_TRUNC, 'text-center group-hover:bg-purple-50')}
                                                title={formatUpdatedAt(c.updated_at)}
                                            >
                                                {formatUpdatedAt(c.updated_at)}
                                            </td>
                                            <td className={cn(BEST_MATCH_TD_ACTIONS, 'group-hover:bg-purple-50')} onClick={(e) => e.stopPropagation()}>
                                                {nid !== null ? (
                                                    <InstantHoverTooltip content="Remove from shortlist">
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-7 w-7 border-red-200 p-0 text-red-700 hover:bg-red-50"
                                                            disabled={removingCandidateId === nid}
                                                            aria-label="Remove from shortlist"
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
                                                                <UserMinus className="h-3.5 w-3.5" aria-hidden />
                                                            )}
                                                        </Button>
                                                    </InstantHoverTooltip>
                                                ) : (
                                                    '—'
                                                )}
                                            </td>
                                        </tr>
                                            {isExpanded && (
                                                <tr key={`${String(c.id)}-screening`} className="border-b border-purple-100 bg-purple-50/20">
                                                    <td colSpan={19} className="min-w-0 px-3 py-3 sm:px-4">
                                                        <div className="mb-4 inline-flex rounded-lg border border-purple-100 bg-white p-1 shadow-sm">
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
                                                            <div className="rounded-xl border border-purple-100 bg-gradient-to-b from-purple-50/30 to-white p-4 sm:p-5">
                                                                <CandidateScreeningPanel
                                                                    row={activeDraft}
                                                                    loading={screeningQuery.isLoading || (screeningQuery.isFetching && !activeDraft)}
                                                                    error={panelError}
                                                                    stageChoices={stageChoicesQuery.data ?? []}
                                                                    saving={savingCandidateId === nid}
                                                                    saveError={panelSaveError}
                                                                    dirty={isScreeningRowDirty(
                                                                        activeDraft,
                                                                        screeningQuery.data ?? undefined,
                                                                    )}
                                                                    onDetailChange={updateExpandedDetail}
                                                                    onWorksheetChange={updateExpandedWorksheet}
                                                                    onSave={saveExpandedScreening}
                                                                    onFooterStateChange={
                                                                        isExpanded && expandedDetailTab === 'screening'
                                                                            ? handleScreeningFooterStateChange
                                                                            : undefined
                                                                    }
                                                                />
                                                            </div>
                                                        ) : (
                                                            <div className="rounded-xl border border-purple-100 bg-gradient-to-b from-purple-50/30 to-white p-4 sm:p-5">
                                                                <CandidateNotesPanel
                                                                    candidateId={c.id}
                                                                    compact
                                                                    textareaId={`best-match-notes-${String(c.id)}`}
                                                                    actionsPlacement="embedded"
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
                    </CandidatesListFilterToolbar>
                </div>

                <FormActionFooter
                    sticky={false}
                    className="shrink-0 px-3 py-2 sm:px-4"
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
            <BulkEmailModal
                open={showBulkEmailModal}
                onOpenChange={(nextOpen) => {
                    setShowBulkEmailModal(nextOpen);
                    if (!nextOpen) {
                        window.setTimeout(() => setBulkEmailLaunch(null), 180);
                    }
                }}
                launch={bulkEmailLaunch}
            />
            {whatsAppEnabled ? (
                <BulkWhatsAppModal
                    open={showBulkWhatsAppModal}
                    onOpenChange={setShowBulkWhatsAppModal}
                    candidates={Array.from(selectedIds)
                        .map((id) => candidates.find((c) => candidateNumericId(c) === id))
                        .filter((c): c is Candidate => c != null)}
                />
            ) : null}
            <ShortlistStatusReportModal
                open={showShortlistReport}
                model={shortlistReportModel}
                onSendEmail={() => void openBulkEmailForShortlist(true)}
                sendEmailLoading={openingBulkEmail}
                onClose={() => {
                    setShowShortlistReport(false);
                    window.setTimeout(() => setShortlistReportModel(null), 180);
                }}
            />
        </div>
    );
}
