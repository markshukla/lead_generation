'use client';

import { useState, useEffect, Suspense, useCallback, useMemo, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
    Search, Download, Eye, FileEdit, Trash2, Mail,
    Plus, Loader2, Upload, FileText, ScrollText
} from 'lucide-react';
import {
    candidateService,
    Candidate,
} from '@/modules/candidates/services/candidateService';
import { CandidatesListFilterToolbar } from '@/modules/candidates/components/CandidatesListFilterToolbar';
import { useCandidateListFilters } from '@/modules/candidates/hooks/useCandidateListFilters';

import { ContactCandidatePanel, type ContactPanelTab } from '@/modules/candidates/components/ContactCandidatePanel';
import { TextOverflowTooltip } from '@/components/ui/TextOverflowTooltip';
import { LocationSuggestInput } from '@/components/ui/LocationSuggestInput';
import { extractValidationFieldErrors, getApiError } from '@/lib/apiUtils';
import {
    isValidEmail,
    PHONE_EXAMPLE_PLACEHOLDER,
    validateCandidateForm,
    validateCandidateFormField,
    type CandidateFormFieldKey,
} from '@/modules/candidates/validation/candidateValidation';
import { TablePagination } from '@/components/ui/TablePagination';
import { DEFAULT_TABLE_PAGE_SIZE, getPaginationRange } from '@/lib/paginationUtils';
import { cn } from '@/lib/utils';
import {
    TABLE_ACTIONS_HEAD_CLASS,
    TABLE_HEAD_CELL_CLASS,
    TABLE_HEADER_BORDER_CLASS,
    TABLE_HEADER_CLASS,
} from '@/shared/table/tableStyles';
import { AddCandidateModal } from './AddCandidateModal';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { resolveCandidateResumeDocumentLinks } from '@/modules/candidates/utils/candidateResumeDocument';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { BulkImportModal } from '@/modules/candidates/bulk';
import { useResumeUploadLimits } from '@/hooks/useResumeUploadLimits';
import { filterResumeFilesWithinLimit } from '@/modules/candidates/utils/resumeUploadValidation';
import { downloadCandidateResumes } from '@/modules/candidates/utils/resumeDownload';
import { BulkEmailModal } from '@/modules/bulk-email/components/BulkEmailModal';
import { BulkWhatsAppModal } from '@/modules/bulk-whatsapp/components/BulkWhatsAppModal';
import { SendChannelMenu } from '@/components/SendChannelMenu';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import { toast } from 'sonner';
import {
    createLaunchConfig,
    recipientInputsFromCandidates,
    resolveJobContextFromCandidates,
} from '@/modules/bulk-email/utils/recipients';
import type { BulkEmailLaunchConfig } from '@/modules/bulk-email/types';
import { useInlineFieldEdit } from '@/shared/inlineEdit/useInlineFieldEdit';
import { EDITABLE_CELL, INLINE_INPUT, INLINE_SELECT } from '@/shared/inlineEdit/inlineEditStyles';
import {
    buildCandidateInlinePayload,
    buildInlineCandidateDraft,
    CANDIDATE_INLINE_SOURCE_LABELS,
    CANDIDATE_INLINE_SOURCE_OPTIONS,
} from '@/modules/candidates/inlineEdit/candidateInlineEdit';

// ─── Helpers ─────────────────────────────────────────────────────────────────
const AVATAR_COLORS = [
    { bg: 'bg-[#E0EDFF]', text: 'text-[#1E40AF]' },   // Blue (RD)
    { bg: 'bg-[#D1FAE5]', text: 'text-[#065F46]' },   // Green (VM)
    { bg: 'bg-[#FCE7F3]', text: 'text-[#9D174D]' },   // Pink (DA)
    { bg: 'bg-[#DCFCE7]', text: 'text-[#166534]' },   // Light Green (SO)
    { bg: 'bg-[#F3E8FF]', text: 'text-[#6B21A8]' },   // Purple 
    { bg: 'bg-[#FEF9C3]', text: 'text-[#854D0E]' },   // Yellow
];

const getAvatarColor = (name: string) => {
    const idx = (name.charCodeAt(0) + (name.charCodeAt(1) || 0)) % AVATAR_COLORS.length;
    return AVATAR_COLORS[idx];
};

import { CandidateStatusSelect } from '@/modules/candidates/components/CandidateStatusSelect';
import { candidateKeys } from '@/modules/candidates/queryKeys';
import {
    blockInvalidExpectedJoiningSave,
    todayDateInputValue,
} from '@/shared/validation/expectedJoiningDate';
import { blockInvalidPhoneSave } from '@/shared/validation/phone';

const getInitials = (name: string) => {
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
};

function isSameCandidate(a: Candidate, b: Candidate): boolean {
    if (a.id != null && b.id != null) return String(a.id) === String(b.id);
    return a.primary_email === b.primary_email;
}

const CANDIDATES_TABLE_COL_COUNT = 24;

function summarizeListItems(items: string[] | undefined, maxShow = 2): { text: string; title: string } {
    if (!items?.length) return { text: '—', title: '' };
    const title = items.join(', ');
    if (items.length <= maxShow) return { text: title, title };
    const shown = items.slice(0, maxShow).join(', ');
    return { text: `${shown} +${items.length - maxShow}`, title };
}

function formatTableCtc(value: number | undefined | null): string {
    if (value == null || Number.isNaN(Number(value))) return '—';
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number(value));
}

function formatExpectedJoiningCell(raw: string | null | undefined): string {
    if (raw == null || raw === '') return '';
    const d = String(raw).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return String(raw);
    try {
        return new Date(`${d}T12:00:00`).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        });
    } catch {
        return d;
    }
}

function CandidatesPageInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const queryClient = useQueryClient();
    const { data: resumeUploadLimits } = useResumeUploadLimits();
    const [currentPage, setCurrentPage] = useState(1);
    const PAGE_SIZE = DEFAULT_TABLE_PAGE_SIZE;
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
        activeFilterCount,
        removeFilterChip,
        clearAllFilters,
        rangeFilterErrors,
        hasInvalidRangeFilters,
        listParams,
    } = useCandidateListFilters(currentPage, setCurrentPage);
    const [activeCandidate, setActiveCandidate] = useState<Candidate | null>(null);
    const [selectedCandidate, setSelectedCandidate] = useState<{ candidate: Candidate; initialTab: ContactPanelTab } | null>(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState<Candidate | null>(null);
    const [editingCandidateData, setEditingCandidateData] = useState<Candidate | null>(null);
    const [showBulkImport, setShowBulkImport] = useState(false);
    const [bulkFiles, setBulkFiles] = useState<File[] | null>(null);
    const [selectedCandidateIds, setSelectedCandidateIds] = useState<Set<number>>(new Set());
    const [isDownloadingResumes, setIsDownloadingResumes] = useState(false);
    const [showBulkEmailModal, setShowBulkEmailModal] = useState(false);
    const [showBulkWhatsAppModal, setShowBulkWhatsAppModal] = useState(false);
    const { data: whatsAppEnabled } = useWhatsAppEnabled();
    const [bulkEmailLaunch, setBulkEmailLaunch] = useState<BulkEmailLaunchConfig | null>(null);
    const drawerRowRef = useRef<HTMLDivElement>(null);
    const tableCardRef = useRef<HTMLDivElement>(null);
    const selectAllCheckboxRef = useRef<HTMLInputElement>(null);

    const {
        data: listQueryData,
        isLoading,
        isFetching,
    } = useQuery({
        queryKey: candidateKeys.list(listParams),
        placeholderData: keepPreviousData,
        staleTime: 30_000,
        queryFn: async ({ signal }) => {
            const response = await candidateService.getCandidates(listParams, { signal });
            let data: Candidate[] = [];
            let total = 0;
            if (Array.isArray(response)) {
                data = response;
                total = data.length;
            } else if (
                response &&
                typeof response === 'object' &&
                'results' in response &&
                Array.isArray((response as { results: unknown }).results)
            ) {
                const paginated = response as { count?: number; results: Candidate[] };
                data = paginated.results;
                total = paginated.count ?? data.length;
            }
            return { data, total };
        },
    });

    const candidates = useMemo(() => listQueryData?.data ?? [], [listQueryData?.data]);
    const totalCount = listQueryData?.total ?? 0;
    const visibleCandidateIds = useMemo(
        () => candidates.map((candidate) => candidate.id).filter((id): id is number => typeof id === 'number'),
        [candidates],
    );
    const selectedCount = selectedCandidateIds.size;
    const allVisibleSelected =
        visibleCandidateIds.length > 0 && visibleCandidateIds.every((id) => selectedCandidateIds.has(id));
    const someVisibleSelected = visibleCandidateIds.some((id) => selectedCandidateIds.has(id));

    useEffect(() => {
        if (!activeCandidate) return;
        const stillVisible = candidates.some((c) => isSameCandidate(c, activeCandidate));
        if (!stillVisible) {
            setActiveCandidate(null);
            setSelectedCandidate(null);
        }
    }, [candidates, activeCandidate]);

    useEffect(() => {
        setSelectedCandidateIds((previous) => {
            const visible = new Set(visibleCandidateIds);
            const next = new Set([...previous].filter((id) => visible.has(id)));
            return next.size === previous.size ? previous : next;
        });
    }, [visibleCandidateIds]);

    useEffect(() => {
        if (selectAllCheckboxRef.current) {
            selectAllCheckboxRef.current.indeterminate = someVisibleSelected && !allVisibleSelected;
        }
    }, [allVisibleSelected, someVisibleSelected]);

    const openContactPanel = useCallback((candidate: Candidate, initialTab: ContactPanelTab = 'email') => {
        setActiveCandidate(candidate);
        setSelectedCandidate({ candidate, initialTab });
    }, []);

    const toggleCandidateSelection = useCallback((candidateId: number) => {
        setSelectedCandidateIds((previous) => {
            const next = new Set(previous);
            if (next.has(candidateId)) {
                next.delete(candidateId);
            } else {
                next.add(candidateId);
            }
            return next;
        });
    }, []);

    const toggleVisibleSelection = useCallback(() => {
        setSelectedCandidateIds((previous) => {
            if (visibleCandidateIds.length === 0) return previous;
            const next = new Set(previous);
            const shouldSelectAll = !visibleCandidateIds.every((id) => next.has(id));
            visibleCandidateIds.forEach((id) => {
                if (shouldSelectAll) {
                    next.add(id);
                } else {
                    next.delete(id);
                }
            });
            return next;
        });
    }, [visibleCandidateIds]);

    const clearSelection = useCallback(() => {
        setSelectedCandidateIds(new Set<number>());
    }, []);

    const downloadSelectedResumes = useCallback(async () => {
        if (selectedCandidateIds.size === 0 || isDownloadingResumes) return;
        setIsDownloadingResumes(true);
        try {
            await downloadCandidateResumes(selectedCandidateIds);
        } catch (error) {
            alert(getApiError(error) || 'Could not download selected resumes.');
        } finally {
            setIsDownloadingResumes(false);
        }
    }, [isDownloadingResumes, selectedCandidateIds]);

    const openBulkEmailModal = useCallback(() => {
        if (selectedCandidateIds.size === 0) return;
        const selected = candidates.filter(
            (candidate) => typeof candidate.id === 'number' && selectedCandidateIds.has(candidate.id),
        );
        const jobContext = resolveJobContextFromCandidates(selected);
        const launch = createLaunchConfig(
            recipientInputsFromCandidates(selected, jobContext),
            'candidates',
            jobContext,
        );
        setBulkEmailLaunch(launch);
        setShowBulkEmailModal(true);
    }, [candidates, selectedCandidateIds]);

    const openWhatsAppAction = useCallback(() => {
        if (selectedCandidateIds.size === 0) return;
        if (whatsAppEnabled) {
            setShowBulkWhatsAppModal(true);
            return;
        }
        toast('WhatsApp send functionality will be implemented in a future release.');
    }, [selectedCandidateIds, whatsAppEnabled]);

    const {
        inlineDraft,
        editingCell: inlineEditingCell,
        startEdit: startInlineEdit,
        cancelEdit: cancelInlineEdit,
        updateDraft: updateInlineDraft,
        isEditing: isInlineEditingCell,
        handleInlineKeyDown,
        renderControls: renderInlineEditControls,
    } = useInlineFieldEdit({
        buildDraft: buildInlineCandidateDraft,
        buildPayload: buildCandidateInlinePayload,
        onSave: async (id, payload) => {
            if (
                'expected_joining' in payload &&
                blockInvalidExpectedJoiningSave(payload.expected_joining, toast.error)
            ) {
                throw new Error('Invalid expected joining date.');
            }
            if ('phone' in payload && blockInvalidPhoneSave(payload.phone, toast.error)) {
                throw new Error('Invalid phone number.');
            }
            await candidateService.updateCandidate(id, payload);
            await queryClient.invalidateQueries({ queryKey: candidateKeys.all });
        },
        onStartEdit: () => setSelectedCandidate(null),
        onSaveError: (err) => alert(getApiError(err) || 'Failed to update candidate.'),
    });

    const openAddCandidateModal = () => {
        setEditingCandidateData(null);
        setShowAddModal(true);
    };

    const openCandidateEditor = (candidate: Candidate) => {
        setSelectedCandidate(null);
        cancelInlineEdit();
        setEditingCandidateData(candidate);
        setShowAddModal(true);
    };

    /** Open edit modal when returning from contact page with ?edit=id */
    useEffect(() => {
        const edit = searchParams.get('edit');
        if (!edit || candidates.length === 0) return;
        const c = candidates.find((x) => String(x.id) === String(edit));
        if (c) {
            openCandidateEditor(c);
        }
        router.replace('/candidates', { scroll: false });
    }, [searchParams, candidates, router]);

    const handleAddSuccess = (_candidate: Candidate, isEdit?: boolean) => {
        void queryClient.invalidateQueries({ queryKey: candidateKeys.all });
        if (!isEdit) {
            setCurrentPage(1);
        }
    };

    const handleDelete = async () => {
        if (!showDeleteModal || !showDeleteModal.id) return;
        try {
            await candidateService.deleteCandidate(showDeleteModal.id);
            setShowDeleteModal(null);
            void queryClient.invalidateQueries({ queryKey: candidateKeys.all });
        } catch (err) {
            const status = (err as { response?: { status?: number } })?.response?.status;
            if (status !== 403) {
                console.error('Failed to delete candidate:', err);
            }
            alert(getApiError(err) || 'Failed to delete candidate. Please try again.');
        }
    };

    const { rangeStart, rangeEnd, totalPages } = getPaginationRange(currentPage, PAGE_SIZE, totalCount);

    const hasListRefinement =
        activeFilterCount > 0 ||
        textDraft.search.trim() !== '' ||
        (statusFilter !== 'All Status' && statusFilter !== 'Rejected');
    const totalActiveProfilesLabel = hasListRefinement
        ? `Matching active profiles-${totalCount.toLocaleString()}`
        : `Total Active Profiles-${totalCount.toLocaleString()}`;

    const BULK_FILE_ACCEPT =
        '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    const handleBulkFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const fileList = e.target.files;
        if (!fileList?.length) return;
        // Snapshot before clearing: FileList can be a live view; clearing the input can empty it in some browsers.
        const picked = Array.from(fileList);
        e.target.value = '';
        const { accepted, rejected } = filterResumeFilesWithinLimit(picked, resumeUploadLimits);
        if (rejected.length > 0) {
            alert(rejected.join('\n'));
        }
        if (!accepted.length) return;
        setBulkFiles(accepted);
        setShowBulkImport(true);
    };

    const handleExportCsv = async () => {
        try {
            const { page: _page, ...rest } = listParams;
            const blob = await candidateService.exportCandidatesCsvBlob(rest);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'candidates_export.csv';
            a.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            console.error('Export failed', err);
            alert(getApiError(err) || 'Export failed.');
        }
    };

    const CP = 'px-4 py-3.5 whitespace-nowrap';

    return (
        <div className="flex h-full min-h-0 max-h-full w-full flex-col overflow-hidden bg-transparent">
            {/* Main column: title, then card + drawer row share one height band */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                {/* ── Page Header — Add Candidate top-right (reference layout above table card) ── */}
                <div className="flex flex-wrap shrink-0 items-center justify-between gap-3 pt-1 pb-3">
                    <div className="min-w-0 flex-1 basis-[200px]">
                        <h1 className="text-xl font-semibold text-[var(--text-strong)] leading-tight">Candidates</h1>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <p className="text-[13px] font-semibold text-[var(--text-muted)]">{totalActiveProfilesLabel}</p>
                            {totalPages > 1 ? (
                                <span className="text-[12px] text-[var(--text-subtle)]">
                                    Page{' '}
                                    <span className="font-semibold text-[var(--text)]">{currentPage}</span> of{' '}
                                    <span className="font-semibold text-[var(--text)]">{totalPages}</span>
                                </span>
                            ) : null}
                        </div>
                    </div>
                    <div className="flex flex-wrap shrink-0 items-center gap-2 sm:gap-3">
                        {/*
                          Programmatic ref.click() on a hidden file input is unreliable in Safari and some browsers.
                          htmlFor on a styled label is the standard pattern to open the native file picker.
                        */}
                        <input
                            id="candidates-bulk-resume-input"
                            type="file"
                            multiple
                            accept={BULK_FILE_ACCEPT}
                            className="sr-only"
                            tabIndex={-1}
                            title="Select multiple resumes: hold ⌘ (Mac) or Ctrl (Windows) and click each file, or Shift+click a range."
                            onChange={handleBulkFileChange}
                        />
                        <label
                            htmlFor="candidates-bulk-resume-input"
                            title="Select multiple resumes: hold ⌘ (Mac) or Ctrl (Windows) while choosing files."
                            className="inline-flex cursor-pointer shrink-0 items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3.5 h-9 text-xs font-semibold text-[var(--text)] shadow-2xs transition-colors hover:bg-[var(--surface-muted)]"
                        >
                            <Upload className="h-3.5 w-3.5" aria-hidden />
                            Bulk Upload
                        </label>
                        <button
                            type="button"
                            onClick={openAddCandidateModal}
                            className="inline-flex shrink-0 items-center gap-1.5 px-3.5 h-9 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--text-inverse)] text-xs font-semibold rounded-[var(--radius-sm)] shadow-2xs transition-colors"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Add Candidate
                        </button>
                    </div>
                </div>

                {/* Card + contact drawer: same top, same height (flex stretch) */}
                <div ref={drawerRowRef} className="flex min-h-0 flex-1 items-stretch gap-0 transition-[gap] duration-300">
                    {/* ── Table Card — flex-1; square inner corner when drawer open for flush join ── */}
                    <div
                        ref={tableCardRef}
                        className={cn(
                            'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border border-gray-100 bg-white shadow-sm',
                            selectedCandidate ? 'rounded-l-2xl rounded-r-none border-r-0' : 'rounded-2xl'
                        )}
                    >
                        <div className="flex min-h-0 flex-1 flex-row items-stretch overflow-hidden">
                            <CandidatesListFilterToolbar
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
                                filterChips={filterChips}
                                activeFilterCount={activeFilterCount}
                                removeFilterChip={removeFilterChip}
                                clearAllFilters={clearAllFilters}
                                rangeStart={rangeStart}
                                rangeEnd={rangeEnd}
                                totalCount={totalCount}
                                totalCountEntityLabel="active profiles"
                                extraActions={
                                    <button
                                        type="button"
                                        onClick={() => void handleExportCsv()}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-medium text-gray-600 transition-colors hover:bg-gray-50"
                                    >
                                        <Download className="h-3.5 w-3.5" />
                                        Export
                                    </button>
                                }
                            >
                                {selectedCount > 0 ? (
                                    <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--accent-muted)] bg-[var(--accent-soft)] px-3 py-2">
                                        <span className="text-xs font-semibold text-[var(--accent-strong)]">
                                            {selectedCount} candidate{selectedCount === 1 ? '' : 's'} selected
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={downloadSelectedResumes}
                                                disabled={isDownloadingResumes}
                                                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--text-inverse)] shadow-2xs transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                                            >
                                                {isDownloadingResumes ? (
                                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                                ) : (
                                                    <Download className="h-3.5 w-3.5" aria-hidden />
                                                )}
                                                Download Resumes
                                            </button>
                                            <SendChannelMenu
                                                disabled={isDownloadingResumes}
                                                onEmail={openBulkEmailModal}
                                                onWhatsApp={openWhatsAppAction}
                                            />
                                            <button
                                                type="button"
                                                onClick={clearSelection}
                                                disabled={isDownloadingResumes}
                                                className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
                                            >
                                                Clear Selection
                                            </button>
                                        </div>
                                    </div>
                                ) : null}

                                {/* Table — fills remaining card height (same vertical band as contact panel) */}
                                <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                                    <table className="w-full text-sm text-left table-auto min-w-[2200px]">
                                        <thead className={TABLE_HEADER_CLASS}>
                                            <tr className={TABLE_HEADER_BORDER_CLASS}>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[44px] text-center')}>
                                                    <input
                                                        ref={selectAllCheckboxRef}
                                                        type="checkbox"
                                                        checked={allVisibleSelected}
                                                        aria-checked={allVisibleSelected ? 'true' : someVisibleSelected ? 'mixed' : 'false'}
                                                        disabled={visibleCandidateIds.length === 0}
                                                        onChange={toggleVisibleSelection}
                                                        className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                                        title="Select visible candidates"
                                                    />
                                                </th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[180px]')}>Full Name</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Status</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[120px]')}>Job Applied For</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[120px]')}>Industry Desig.</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Phone</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[120px]')}>Current Title</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[120px]')}>Current Desig.</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[120px]')}>Company</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Location</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Pref. Location</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[70px]')}>Source</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[70px]')}>Yrs Exp</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Interviews</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Date Applied</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[110px]')}>Skills</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[90px]')}>Tags</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[90px]')}>Notice</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[80px]')}>Curr CTC</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[80px]')}>Exp. CTC</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[100px]')}>Exp. Joining</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[56px] text-center')}>Resume</th>
                                                <th className={cn(TABLE_HEAD_CELL_CLASS, 'min-w-[56px] text-center')}>Offer</th>
                                                <th className={cn(TABLE_ACTIONS_HEAD_CLASS, TABLE_HEAD_CELL_CLASS)}>
                                                    Actions
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-50">
                                            {isLoading ? (
                                                Array.from({ length: 5 }).map((_, i) => (
                                                    <tr key={i}>
                                                        {Array.from({ length: CANDIDATES_TABLE_COL_COUNT }).map((_, j) => (
                                                            <td key={j} className={CP}>
                                                                <div className="h-4 bg-gray-100 rounded-md animate-pulse" style={{ width: j === 0 ? '60%' : '40%' }} />
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))
                                            ) : candidates.length === 0 ? (
                                                <tr>
                                                    <td colSpan={CANDIDATES_TABLE_COL_COUNT} className="px-4 py-14 text-center">
                                                        <div className="flex flex-col items-center gap-2 text-gray-400">
                                                            <Search className="h-7 w-7 opacity-30" />
                                                            <p className="text-sm font-medium text-gray-500">No candidates found</p>
                                                            <p className="text-xs">Try adjusting your search or add a new candidate</p>
                                                            <button onClick={openAddCandidateModal} className="mt-2 px-4 py-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--text-inverse)] text-xs font-semibold rounded-[var(--radius-sm)] flex items-center gap-1.5 transition">
                                                                <Plus className="h-3 w-3" /> Add First Candidate
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ) : (
                                                candidates.map((candidate, idx) => {
                                                    const color = getAvatarColor(candidate.full_name);
                                                    const initials = getInitials(candidate.full_name);
                                                    const rowKey = candidate.id ?? `${candidate.primary_email}-${idx}`;
                                                    const candidateId = typeof candidate.id === 'number' ? candidate.id : null;
                                                    const isSelected = candidateId != null && selectedCandidateIds.has(candidateId);
                                                    const isAnyInlineEditing =
                                                        inlineEditingCell?.id === String(candidate.id);
                                                    const isRowActive =
                                                        !!activeCandidate && isSameCandidate(activeCandidate, candidate);

                                                    return (
                                                        <tr
                                                            key={rowKey}
                                                            className={cn(
                                                                'group cursor-pointer transition-colors',
                                                                isAnyInlineEditing
                                                                    ? 'bg-[var(--surface-selected)]'
                                                                    : isRowActive
                                                                        ? 'bg-[var(--surface-selected)] border-l-2 border-l-[var(--accent)]'
                                                                        : 'bg-[var(--surface)] hover:bg-[var(--surface-muted)] border-l-2 border-l-transparent'
                                                            )}
                                                            onClick={() => {
                                                                if (isAnyInlineEditing) return;
                                                                setActiveCandidate(candidate);
                                                            }}
                                                        >
                                                            <td className={`${CP} text-center`} onClick={(e) => e.stopPropagation()}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isSelected}
                                                                    disabled={candidateId == null}
                                                                    onChange={() => {
                                                                        if (candidateId != null) toggleCandidateSelection(candidateId);
                                                                    }}
                                                                    className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)]"
                                                                    aria-label={`Select ${candidate.full_name || 'candidate'}`}
                                                                />
                                                            </td>
                                                            {/* Full Name + Avatar */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL)}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'full_name');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                <div className="flex items-center gap-2.5">
                                                                    <div className={`h-8 w-8 rounded-full flex items-center justify-center font-bold text-[12px] shrink-0 ${color.bg} ${color.text}`}>
                                                                        {initials}
                                                                    </div>
                                                                    <div className="min-w-0 flex-1">
                                                                        {isInlineEditingCell(candidate, 'full_name') && inlineDraft ? (
                                                                            <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                                <input
                                                                                    type="text"
                                                                                    value={inlineDraft.full_name}
                                                                                    onChange={(e) => updateInlineDraft('full_name', e.target.value)}
                                                                                    onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                                    className={INLINE_INPUT}
                                                                                    placeholder="Full name"
                                                                                />
                                                                                {renderInlineEditControls(candidate, 'full_name')}
                                                                            </div>
                                                                        ) : (
                                                                            <p
                                                                                className="font-semibold text-[var(--text-strong)] text-[13px] leading-snug group-hover:text-[var(--accent)] transition-colors truncate max-w-[180px]"
                                                                                onDoubleClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    startInlineEdit(candidate, 'full_name');
                                                                                }}
                                                                                title="Double-click to edit name"
                                                                            >
                                                                                {candidate.full_name}
                                                                            </p>
                                                                        )}

                                                                        {isInlineEditingCell(candidate, 'primary_email') && inlineDraft ? (
                                                                            <div className="mt-1.5 min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                                <input
                                                                                    type="email"
                                                                                    value={inlineDraft.primary_email}
                                                                                    onChange={(e) => updateInlineDraft('primary_email', e.target.value)}
                                                                                    onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                                    className={INLINE_INPUT}
                                                                                    placeholder="Email address"
                                                                                />
                                                                                {renderInlineEditControls(candidate, 'primary_email')}
                                                                            </div>
                                                                        ) : (
                                                                            <p
                                                                                className="text-[11px] text-gray-400 truncate max-w-[180px]"
                                                                                onDoubleClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    startInlineEdit(candidate, 'primary_email');
                                                                                }}
                                                                                title="Double-click to edit email"
                                                                            >
                                                                                {candidate.primary_email}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </td>
                                                            {/* Status */}
                                                            <td className={cn(CP)} onClick={(e) => e.stopPropagation()}>
                                                                <CandidateStatusSelect
                                                                    candidateId={candidate.id}
                                                                    status={candidate.status || 'new'}
                                                                />
                                                            </td>
                                                            {/* Job Applied For */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[13px] text-gray-600 max-w-[140px] truncate')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'designation_applied_for');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'designation_applied_for') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.designation_applied_for}
                                                                            onChange={(e) => updateInlineDraft('designation_applied_for', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Job applied for"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'designation_applied_for')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.job_applied_for || <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Industry designation */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px]')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'industry_designation');
                                                                }}
                                                            >
                                                                {isInlineEditingCell(candidate, 'industry_designation') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.industry_designation}
                                                                            onChange={(e) => updateInlineDraft('industry_designation', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Industry designation"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'industry_designation')}
                                                                    </div>
                                                                ) : (
                                                                    <TextOverflowTooltip text={candidate.industry_designation || ''} />
                                                                )}
                                                            </td>
                                                            {/* Phone */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'phone');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'phone') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.phone}
                                                                            onChange={(e) => updateInlineDraft('phone', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder={PHONE_EXAMPLE_PLACEHOLDER}
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'phone')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.phone || <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Current Title */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px]')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'current_title');
                                                                }}
                                                            >
                                                                {isInlineEditingCell(candidate, 'current_title') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.current_title}
                                                                            onChange={(e) => updateInlineDraft('current_title', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Current title"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'current_title')}
                                                                    </div>
                                                                ) : (
                                                                    <TextOverflowTooltip text={candidate.current_title || ''} />
                                                                )}
                                                            </td>
                                                            {/* Current designation */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px] truncate')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'current_designation');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'current_designation') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.current_designation}
                                                                            onChange={(e) => updateInlineDraft('current_designation', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Current designation"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'current_designation')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.current_designation || <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Company */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px]')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'current_company');
                                                                }}
                                                            >
                                                                {isInlineEditingCell(candidate, 'current_company') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.current_company}
                                                                            onChange={(e) => updateInlineDraft('current_company', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Company"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'current_company')}
                                                                    </div>
                                                                ) : (
                                                                    <TextOverflowTooltip text={candidate.current_company || ''} />
                                                                )}
                                                            </td>
                                                            {/* Location */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[120px] truncate')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'current_location');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'current_location') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <LocationSuggestInput
                                                                            value={inlineDraft.current_location}
                                                                            onChange={(next) => updateInlineDraft('current_location', next)}
                                                                            placeholder="Location"
                                                                            className={INLINE_INPUT}
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'current_location')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.current_location || <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Preferred location */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[120px] truncate')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'preferred_location');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'preferred_location') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <LocationSuggestInput
                                                                            value={inlineDraft.preferred_location}
                                                                            onChange={(next) => updateInlineDraft('preferred_location', next)}
                                                                            placeholder="Preferred location"
                                                                            className={INLINE_INPUT}
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'preferred_location')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.preferred_location || <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Source */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL)}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'source');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'source') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <select
                                                                            value={inlineDraft.source}
                                                                            onChange={(e) => updateInlineDraft('source', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_SELECT}
                                                                        >
                                                                            {CANDIDATE_INLINE_SOURCE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                                                        </select>
                                                                        {renderInlineEditControls(candidate, 'source')}
                                                                    </div>
                                                                ) : (
                                                                    <span className="text-[11px] text-gray-500">
                                                                        {candidate.source ? (CANDIDATE_INLINE_SOURCE_LABELS[candidate.source.toLowerCase()] ?? candidate.source) : '—'}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            {/* Years Exp */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'years_of_experience');
                                                                }}
                                                                title="Double-click to edit this field"
                                                            >
                                                                {isInlineEditingCell(candidate, 'years_of_experience') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="number"
                                                                            min={0}
                                                                            step={0.5}
                                                                            value={inlineDraft.years_of_experience}
                                                                            onChange={(e) => updateInlineDraft('years_of_experience', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Years"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'years_of_experience')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.years_of_experience != null ? candidate.years_of_experience : <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Interviews */}
                                                            <td
                                                                className={`${CP} text-[11px] text-gray-600 max-w-[140px]`}
                                                                onClick={(e) => e.stopPropagation()}
                                                                title={candidate.interview_schedule || undefined}
                                                            >
                                                                <div className="font-medium text-gray-800">
                                                                    {candidate.interviews_count != null ? candidate.interviews_count : 0}
                                                                </div>
                                                                {candidate.interview_schedule ? (
                                                                    <div className="truncate text-gray-500 mt-0.5">{candidate.interview_schedule}</div>
                                                                ) : null}
                                                            </td>
                                                            {/* Date Applied */}
                                                            <td className={`${CP} text-[12px] text-gray-500`}>
                                                                {candidate.date_applied
                                                                    ? new Date(candidate.date_applied).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' })
                                                                    : <span className="text-gray-300">—</span>}
                                                            </td>
                                                            {/* Skills */}
                                                            <td
                                                                className={cn(CP, 'text-[11px] text-gray-600 max-w-[140px] truncate')}
                                                                title={summarizeListItems(candidate.skills).title || undefined}
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {summarizeListItems(candidate.skills).text}
                                                            </td>
                                                            {/* Tags */}
                                                            <td
                                                                className={cn(CP, 'text-[11px] text-gray-600 max-w-[120px] truncate')}
                                                                title={summarizeListItems(candidate.tags).title || undefined}
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {summarizeListItems(candidate.tags).text}
                                                            </td>
                                                            {/* Notice */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[11px] text-gray-600 max-w-[100px] truncate')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'notice_period');
                                                                }}
                                                                title="Double-click to edit"
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {isInlineEditingCell(candidate, 'notice_period') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="text"
                                                                            value={inlineDraft.notice_period}
                                                                            onChange={(e) => updateInlineDraft('notice_period', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Notice period"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'notice_period')}
                                                                    </div>
                                                                ) : (
                                                                    candidate.notice_period || <span className="text-gray-300">—</span>
                                                                )}
                                                            </td>
                                                            {/* Current CTC */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[11px] text-gray-600 tabular-nums')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'current_ctc');
                                                                }}
                                                                title="Double-click to edit"
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {isInlineEditingCell(candidate, 'current_ctc') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="number"
                                                                            min={0}
                                                                            value={inlineDraft.current_ctc}
                                                                            onChange={(e) => updateInlineDraft('current_ctc', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Current CTC"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'current_ctc')}
                                                                    </div>
                                                                ) : (
                                                                    formatTableCtc(candidate.current_ctc)
                                                                )}
                                                            </td>
                                                            {/* Expected CTC */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[11px] text-gray-600 tabular-nums')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'expected_ctc');
                                                                }}
                                                                title="Double-click to edit"
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {isInlineEditingCell(candidate, 'expected_ctc') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="number"
                                                                            min={0}
                                                                            value={inlineDraft.expected_ctc}
                                                                            onChange={(e) => updateInlineDraft('expected_ctc', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            className={INLINE_INPUT}
                                                                            placeholder="Expected CTC"
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'expected_ctc')}
                                                                    </div>
                                                                ) : (
                                                                    formatTableCtc(candidate.expected_ctc)
                                                                )}
                                                            </td>
                                                            {/* Expected joining */}
                                                            <td
                                                                className={cn(CP, EDITABLE_CELL, 'text-[11px] text-gray-600 min-w-[100px]')}
                                                                onDoubleClick={(e) => {
                                                                    e.stopPropagation();
                                                                    startInlineEdit(candidate, 'expected_joining');
                                                                }}
                                                                title="Double-click to edit"
                                                            >
                                                                {isInlineEditingCell(candidate, 'expected_joining') && inlineDraft ? (
                                                                    <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                                        <input
                                                                            type="date"
                                                                            min={todayDateInputValue()}
                                                                            value={inlineDraft.expected_joining}
                                                                            onChange={(e) => updateInlineDraft('expected_joining', e.target.value)}
                                                                            onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                            className={INLINE_INPUT}
                                                                        />
                                                                        {renderInlineEditControls(candidate, 'expected_joining')}
                                                                    </div>
                                                                ) : (
                                                                    <>
                                                                        {formatExpectedJoiningCell(candidate.expected_joining ?? undefined) || (
                                                                            <span className="text-gray-300">—</span>
                                                                        )}
                                                                    </>
                                                                )}
                                                            </td>
                                                            {/* Resume */}
                                                            <td className={`${CP} text-center`} onClick={(e) => e.stopPropagation()}>
                                                                <DocumentOpenButton
                                                                    {...resolveCandidateResumeDocumentLinks({
                                                                        id: candidate.id,
                                                                        has_resume: candidate.has_resume,
                                                                        resume: candidate.resume,
                                                                    })}
                                                                    resourceName="resume"
                                                                    title="View Resume"
                                                                    unavailableTitle="Resume unavailable"
                                                                    onUnavailable={(message) => toast.error(message)}
                                                                >
                                                                    <FileText className="h-4 w-4" aria-hidden />
                                                                </DocumentOpenButton>
                                                            </td>
                                                            {/* Offer letter */}
                                                            <td className={`${CP} text-center`} onClick={(e) => e.stopPropagation()}>
                                                                <DocumentOpenButton href={candidate.offer_letter} title="Open offer letter">
                                                                    <ScrollText className="h-4 w-4" aria-hidden />
                                                                </DocumentOpenButton>
                                                            </td>
                                                            {/* Actions — sticky right so column stays visible when contact panel is open */}
                                                            <td
                                                                className={cn(
                                                                    'pr-3 pl-2 py-3.5 whitespace-nowrap sticky right-0 z-20 border-l border-gray-100 shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.1)]',
                                                                    isAnyInlineEditing
                                                                        ? 'bg-[var(--surface-selected)]'
                                                                        : isRowActive
                                                                            ? 'bg-[var(--surface-selected)]'
                                                                            : 'bg-[var(--surface)] group-hover:bg-[var(--surface-muted)]'
                                                                )}
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                <div className="flex items-center justify-end gap-0.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            openContactPanel(candidate, 'email');
                                                                        }}
                                                                        title="Message"
                                                                        className="p-1.5 rounded-[var(--radius-sm)] text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
                                                                    >
                                                                        <Mail className="w-3.5 h-3.5" />
                                                                    </button>
                                                                    <button onClick={(e) => { e.stopPropagation(); openCandidateEditor(candidate); }} title="Edit" className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
                                                                        <FileEdit className="w-3.5 h-3.5" />
                                                                    </button>
                                                                    <button onClick={(e) => { e.stopPropagation(); setShowDeleteModal(candidate); }} title="Delete" className="p-1.5 rounded-md text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors">
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Pagination inside card */}
                                <TablePagination
                                    currentPage={currentPage}
                                    totalCount={totalCount}
                                    pageSize={PAGE_SIZE}
                                    onPageChange={setCurrentPage}
                                    entityLabel="active profiles"
                                    showEdgePageButtons
                                    showFirstButton={false}
                                    showPreviousButton={false}
                                    isLoading={isLoading}
                                    isFetching={isFetching}
                                />
                            </CandidatesListFilterToolbar>
                        </div>
                    </div>

                    {selectedCandidate && (
                        <ContactCandidatePanel
                            candidate={selectedCandidate.candidate}
                            initialTab={selectedCandidate.initialTab}
                            onClose={() => setSelectedCandidate(null)}
                            onViewCandidate={() => {
                                openCandidateEditor(selectedCandidate.candidate);
                            }}
                            onCandidateUpdated={(updated) => {
                                void queryClient.invalidateQueries({ queryKey: candidateKeys.all });
                                setSelectedCandidate((prev) =>
                                    prev && String(prev.candidate.id) === String(updated.id)
                                        ? { ...prev, candidate: { ...prev.candidate, ...updated } }
                                        : prev
                                );
                            }}
                        />
                    )}
                </div>
            </div>

            {/* Modals */}
            {whatsAppEnabled ? (
                <BulkWhatsAppModal
                    open={showBulkWhatsAppModal}
                    onOpenChange={setShowBulkWhatsAppModal}
                    candidates={candidates.filter(
                        (c) => typeof c.id === 'number' && selectedCandidateIds.has(c.id),
                    )}
                />
            ) : null}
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
            {showBulkImport && bulkFiles && bulkFiles.length > 0 && (
                <BulkImportModal
                    open={showBulkImport}
                    files={bulkFiles}
                    onClose={() => {
                        setShowBulkImport(false);
                        setBulkFiles(null);
                    }}
                    onImportComplete={() => {
                        setCurrentPage(1);
                        void queryClient.invalidateQueries({ queryKey: candidateKeys.all });
                    }}
                />
            )}
            {showAddModal && <AddCandidateModal initialData={editingCandidateData || undefined} onClose={() => { setShowAddModal(false); setEditingCandidateData(null); }} onSuccess={handleAddSuccess} />}

            {/* Delete Confirmation Modal */}
            {showDeleteModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => setShowDeleteModal(null)}>
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col p-6" onClick={e => e.stopPropagation()}>
                        <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mb-4">
                            <Trash2 className="w-6 h-6 text-red-600" />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Delete Candidate</h2>
                        <p className="text-sm text-gray-500 mb-6">
                            Are you sure you want to delete <span className="font-semibold text-gray-800">{showDeleteModal.full_name}</span>? This action cannot be undone.
                        </p>
                        <div className="flex gap-3">
                            <button onClick={() => setShowDeleteModal(null)} className="flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition">
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDelete()}
                                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition"
                            >
                                Delete Candidate
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function CandidatesPage() {
    return (
        <Suspense
            fallback={
                <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">Loading candidates…</div>
            }
        >
            <CandidatesPageInner />
        </Suspense>
    );
}
