'use client';

import { useState, useEffect, Suspense, useCallback, useMemo, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
    Search, Filter, Download, Eye, FileEdit, Trash2, Mail, Check,
    X, Plus, Loader2, Upload, FileText, ScrollText
} from 'lucide-react';
import {
    candidateService,
    Candidate,
    CreateCandidatePayload,
    type CandidateListQueryParams,
} from '@/modules/candidates/services/candidateService';
import {
    CandidatesFilterFacets,
    type CandidateTextFilters,
    type CandidateRangeFilters,
} from '@/modules/candidates/components/CandidatesFilterFacets';

const TEXT_CHIP_LABELS: Record<keyof CandidateTextFilters, string> = {
    search: 'Search',
    full_name: 'Name',
    designation: 'Designation',
    skill: 'Skill',
    notice_period: 'Notice',
};
import { ContactCandidatePanel, type ContactPanelTab } from '@/modules/candidates/components/ContactCandidatePanel';
import { TextOverflowTooltip } from '@/components/ui/TextOverflowTooltip';
import { extractValidationFieldErrors, getApiError } from '@/lib/apiUtils';
import {
    isValidEmail,
    PHONE_EXAMPLE_PLACEHOLDER,
    validateCandidateForm,
    validateCandidateFormField,
    type CandidateFormFieldKey,
} from '@/modules/candidates/validation/candidateValidation';
import { cn } from '@/lib/utils';
import { AddCandidateModal } from './AddCandidateModal';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { toDateInputValue } from '@/modules/candidates/candidateFormUtils';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BulkImportModal } from '@/modules/candidates/bulk';
import { useResumeUploadLimits } from '@/hooks/useResumeUploadLimits';
import { filterResumeFilesWithinLimit } from '@/modules/candidates/utils/resumeUploadValidation';
import { downloadCandidateResumes } from '@/modules/candidates/utils/resumeDownload';
import { BulkEmailModal } from '@/modules/bulk-email/components/BulkEmailModal';
import { SendChannelMenu } from '@/components/SendChannelMenu';
import { toast } from 'sonner';
import {
    createLaunchConfig,
    recipientInputsFromCandidates,
} from '@/modules/bulk-email/utils/recipients';
import type { BulkEmailLaunchConfig } from '@/modules/bulk-email/types';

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

const getInitials = (name: string) => {
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
};

function isSameCandidate(a: Candidate, b: Candidate): boolean {
    if (a.id != null && b.id != null) return String(a.id) === String(b.id);
    return a.primary_email === b.primary_email;
}

const SOURCE_LABELS: Record<string, string> = {
    manual: 'Manual',
    linkedin: 'LinkedIn',
    email: 'Email',
    referral: 'Referral',
    job_portal: 'Job Portal',
    website: 'Website',
    other: 'Other',
};

/** Keep in sync with Add Candidate `SOURCE_OPTIONS`. */
const SOURCE_OPTIONS = [
    { value: 'manual', label: 'Manual Entry' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'email', label: 'Email' },
    { value: 'referral', label: 'Referral' },
    { value: 'job_portal', label: 'Job Portal' },
    { value: 'website', label: 'Company Website' },
    { value: 'other', label: 'Other' },
];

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

function formatFilterChipDate(iso: string): string {
    const d = iso.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return iso.trim() || '—';
    try {
        return new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        });
    } catch {
        return d;
    }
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


type InlineCandidateDraft = {
    full_name: string;
    primary_email: string;
    designation_applied_for: string;
    industry_designation: string;
    phone: string;
    current_title: string;
    current_designation: string;
    current_company: string;
    current_location: string;
    preferred_location: string;
    source: string;
    years_of_experience: string;
    expected_joining: string;
    expected_ctc: string;
    current_ctc: string;
    notice_period: string;
};

type InlineEditableField =
    | 'full_name'
    | 'primary_email'
    | 'designation_applied_for'
    | 'industry_designation'
    | 'phone'
    | 'current_title'
    | 'current_designation'
    | 'current_company'
    | 'current_location'
    | 'preferred_location'
    | 'source'
    | 'years_of_experience'
    | 'expected_joining'
    | 'expected_ctc'
    | 'current_ctc'
    | 'notice_period';

function buildInlineCandidateDraft(candidate: Candidate): InlineCandidateDraft {
    return {
        full_name: candidate.full_name || '',
        primary_email: candidate.primary_email || '',
        designation_applied_for: candidate.designation_applied_for || candidate.job_applied_for || '',
        industry_designation: candidate.industry_designation || '',
        phone: candidate.phone || '',
        current_title: candidate.current_title || '',
        current_designation: candidate.current_designation || '',
        current_company: candidate.current_company || '',
        current_location: candidate.current_location || '',
        preferred_location: candidate.preferred_location || '',
        source: candidate.source || 'manual',
        years_of_experience:
            candidate.years_of_experience != null && candidate.years_of_experience !== undefined
                ? String(candidate.years_of_experience)
                : '',
        expected_joining: toDateInputValue(candidate.expected_joining ?? undefined),
        expected_ctc:
            candidate.expected_ctc != null && candidate.expected_ctc !== undefined
                ? String(candidate.expected_ctc)
                : '',
        current_ctc:
            candidate.current_ctc != null && candidate.current_ctc !== undefined
                ? String(candidate.current_ctc)
                : '',
        notice_period: candidate.notice_period || '',
    };
}

// ─── Main Page ────────────────────────────────────────────────────────────────
function statusFilterToParam(statusFilter: string): string | undefined {
    if (!statusFilter || statusFilter === 'All Status') return undefined;
    return statusFilter.toLowerCase().replace(/\s+/g, '_');
}

function buildCandidateApiParams(
    text: CandidateTextFilters,
    range: CandidateRangeFilters,
    statusFilter: string,
    page: number,
): CandidateListQueryParams {
    const p: CandidateListQueryParams = { page };
    const t = (s: string) => s.trim();
    if (t(text.search)) p.search = t(text.search);
    if (t(text.full_name)) p.full_name = t(text.full_name);
    if (t(text.designation)) p.designation = t(text.designation);
    if (t(text.skill)) p.skill = t(text.skill);
    if (t(text.notice_period)) p.notice_period = t(text.notice_period);
    if (t(range.years_exp_min)) p.years_exp_min = t(range.years_exp_min);
    if (t(range.years_exp_max)) p.years_exp_max = t(range.years_exp_max);
    if (t(range.current_ctc_min)) p.current_ctc_min = t(range.current_ctc_min);
    if (t(range.current_ctc_max)) p.current_ctc_max = t(range.current_ctc_max);
    if (t(range.expected_ctc_min)) p.expected_ctc_min = t(range.expected_ctc_min);
    if (t(range.expected_ctc_max)) p.expected_ctc_max = t(range.expected_ctc_max);
    if (t(range.expected_joining_from)) p.expected_joining_from = t(range.expected_joining_from).slice(0, 10);
    if (t(range.expected_joining_to)) p.expected_joining_to = t(range.expected_joining_to).slice(0, 10);
    const st = statusFilterToParam(statusFilter);
    if (st) p.status = st;
    return p;
}

function CandidatesPageInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const queryClient = useQueryClient();
    const { data: resumeUploadLimits } = useResumeUploadLimits();
    const [textDraft, setTextDraft] = useState<CandidateTextFilters>({
        search: '',
        full_name: '',
        designation: '',
        skill: '',
        notice_period: '',
    });
    const [textCommitted, setTextCommitted] = useState<CandidateTextFilters>(textDraft);
    const [rangeFilters, setRangeFilters] = useState<CandidateRangeFilters>({
        years_exp_min: '',
        years_exp_max: '',
        current_ctc_min: '',
        current_ctc_max: '',
        expected_ctc_min: '',
        expected_ctc_max: '',
        expected_joining_from: '',
        expected_joining_to: '',
    });
    const [filtersPanelOpen, setFiltersPanelOpen] = useState(false);
    const [isOverlayFiltersMode, setIsOverlayFiltersMode] = useState(false);
    const [statusFilter, setStatusFilter] = useState('All Status');
    const [activeCandidate, setActiveCandidate] = useState<Candidate | null>(null);
    const [selectedCandidate, setSelectedCandidate] = useState<{ candidate: Candidate; initialTab: ContactPanelTab } | null>(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState<Candidate | null>(null);
    const [editingCandidateData, setEditingCandidateData] = useState<Candidate | null>(null);
    const [inlineEditingCell, setInlineEditingCell] = useState<{ id: string; field: InlineEditableField } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<InlineCandidateDraft | null>(null);
    const [inlineSavingCellKey, setInlineSavingCellKey] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const PAGE_SIZE = 10;
    const [showBulkImport, setShowBulkImport] = useState(false);
    const [bulkFiles, setBulkFiles] = useState<File[] | null>(null);
    const [selectedCandidateIds, setSelectedCandidateIds] = useState<Set<number>>(new Set());
    const [isDownloadingResumes, setIsDownloadingResumes] = useState(false);
    const [showBulkEmailModal, setShowBulkEmailModal] = useState(false);
    const [bulkEmailLaunch, setBulkEmailLaunch] = useState<BulkEmailLaunchConfig | null>(null);
    const drawerRowRef = useRef<HTMLDivElement>(null);
    const tableCardRef = useRef<HTMLDivElement>(null);
    const selectAllCheckboxRef = useRef<HTMLInputElement>(null);

    const listParams = useMemo(
        () => buildCandidateApiParams(textCommitted, rangeFilters, statusFilter, currentPage),
        [textCommitted, rangeFilters, statusFilter, currentPage],
    );

    const {
        data: listQueryData,
        isLoading,
        isFetching,
    } = useQuery({
        queryKey: candidateKeys.list(listParams),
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
        const launch = createLaunchConfig(
            recipientInputsFromCandidates(selected),
            'candidates',
        );
        setBulkEmailLaunch(launch);
        setShowBulkEmailModal(true);
    }, [candidates, selectedCandidateIds]);

    const openWhatsAppPlaceholder = useCallback(() => {
        toast('WhatsApp send functionality will be implemented in a future release.');
    }, []);

    useEffect(() => {
        const handle = window.setTimeout(() => {
            setTextCommitted((prev) => {
                const same =
                    prev.search === textDraft.search &&
                    prev.full_name === textDraft.full_name &&
                    prev.designation === textDraft.designation &&
                    prev.skill === textDraft.skill &&
                    prev.notice_period === textDraft.notice_period;
                if (!same) setCurrentPage(1);
                return same ? prev : textDraft;
            });
        }, 300);
        return () => window.clearTimeout(handle);
    }, [textDraft]);

    const openAddCandidateModal = () => {
        setEditingCandidateData(null);
        setShowAddModal(true);
    };

    const openCandidateEditor = (candidate: Candidate) => {
        setSelectedCandidate(null);
        setInlineEditingCell(null);
        setInlineDraft(null);
        setEditingCandidateData(candidate);
        setShowAddModal(true);
    };

    const startInlineEdit = (candidate: Candidate, field: InlineEditableField) => {
        setSelectedCandidate(null);
        setInlineEditingCell({ id: String(candidate.id), field });
        setInlineDraft(buildInlineCandidateDraft(candidate));
    };

    const cancelInlineEdit = () => {
        setInlineEditingCell(null);
        setInlineDraft(null);
    };

    const updateInlineDraft = (key: keyof InlineCandidateDraft, value: string) => {
        setInlineDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    };

    const saveInlineEdit = async (candidate: Candidate) => {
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
                case 'designation_applied_for':
                    payload.designation_applied_for = inlineDraft.designation_applied_for.trim();
                    break;
                case 'industry_designation':
                    payload.industry_designation = inlineDraft.industry_designation.trim();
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
                case 'current_company':
                    payload.current_company = inlineDraft.current_company.trim();
                    break;
                case 'current_location':
                    payload.current_location = inlineDraft.current_location.trim();
                    break;
                case 'preferred_location':
                    payload.preferred_location = inlineDraft.preferred_location.trim();
                    break;
                case 'source':
                    payload.source = inlineDraft.source;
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

            await candidateService.updateCandidate(candidate.id, payload);
            await queryClient.invalidateQueries({ queryKey: candidateKeys.all });
            cancelInlineEdit();
        } catch (err) {
            alert(getApiError(err) || 'Failed to update candidate.');
        } finally {
            setInlineSavingCellKey(null);
        }
    };

    const isInlineEditingCell = (candidate: Candidate, field: InlineEditableField) =>
        inlineEditingCell?.id === String(candidate.id) && inlineEditingCell.field === field;

    const isInlineSavingCell = (candidate: Candidate, field: InlineEditableField) =>
        inlineSavingCellKey === `${String(candidate.id)}:${field}`;

    const renderInlineEditControls = (candidate: Candidate, field: InlineEditableField) => {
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
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60"
                >
                    {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                </button>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        cancelInlineEdit();
                    }}
                    disabled={isSaving}
                    title="Cancel"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    };

    const handleInlineKeyDown = async (
        e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
        candidate: Candidate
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
            console.error('Failed to delete candidate:', err);
            alert('Failed to delete candidate. Please try again.');
        }
    };

    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
    const rangeEnd = Math.min(currentPage * PAGE_SIZE, totalCount);

    const updateRange = (patch: Partial<CandidateRangeFilters>) => {
        setRangeFilters((prev) => ({ ...prev, ...patch }));
        setCurrentPage(1);
    };

    const filterChips = useMemo(() => {
        const chips: { id: string; label: string; onRemove: () => void }[] = [];
        const trim = (s: string) => s.trim();
        (Object.keys(TEXT_CHIP_LABELS) as (keyof CandidateTextFilters)[]).forEach((key) => {
            const v = trim(textCommitted[key]);
            if (!v) return;
            const short = v.length > 40 ? `${v.slice(0, 40)}…` : v;
            chips.push({
                id: `text-${String(key)}`,
                label: `${TEXT_CHIP_LABELS[key]}: ${short}`,
                onRemove: () => {
                    setTextDraft((d) => ({ ...d, [key]: '' }));
                    setTextCommitted((c) => ({ ...c, [key]: '' }));
                    setCurrentPage(1);
                },
            });
        });

        if (trim(rangeFilters.years_exp_min) || trim(rangeFilters.years_exp_max)) {
            chips.push({
                id: 'years_exp',
                label: `Experience: ${trim(rangeFilters.years_exp_min) || '…'}–${trim(rangeFilters.years_exp_max) || '…'}`,
                onRemove: () => {
                    setRangeFilters((prev) => ({ ...prev, years_exp_min: '', years_exp_max: '' }));
                    setCurrentPage(1);
                },
            });
        }
        if (trim(rangeFilters.current_ctc_min) || trim(rangeFilters.current_ctc_max)) {
            chips.push({
                id: 'current_ctc',
                label: `Current CTC: ${trim(rangeFilters.current_ctc_min) || '…'}–${trim(rangeFilters.current_ctc_max) || '…'}`,
                onRemove: () => {
                    setRangeFilters((prev) => ({ ...prev, current_ctc_min: '', current_ctc_max: '' }));
                    setCurrentPage(1);
                },
            });
        }
        if (trim(rangeFilters.expected_ctc_min) || trim(rangeFilters.expected_ctc_max)) {
            chips.push({
                id: 'expected_ctc',
                label: `Expected CTC: ${trim(rangeFilters.expected_ctc_min) || '…'}–${trim(rangeFilters.expected_ctc_max) || '…'}`,
                onRemove: () => {
                    setRangeFilters((prev) => ({ ...prev, expected_ctc_min: '', expected_ctc_max: '' }));
                    setCurrentPage(1);
                },
            });
        }
        if (trim(rangeFilters.expected_joining_from) || trim(rangeFilters.expected_joining_to)) {
            const a = trim(rangeFilters.expected_joining_from);
            const b = trim(rangeFilters.expected_joining_to);
            chips.push({
                id: 'expected_joining',
                label: `Joining: ${a ? formatFilterChipDate(a) : '…'} – ${b ? formatFilterChipDate(b) : '…'}`,
                onRemove: () => {
                    setRangeFilters((prev) => ({
                        ...prev,
                        expected_joining_from: '',
                        expected_joining_to: '',
                    }));
                    setCurrentPage(1);
                },
            });
        }
        if (statusFilter && statusFilter !== 'All Status') {
            chips.push({
                id: 'status',
                label: `Status: ${statusFilter}`,
                onRemove: () => {
                    setStatusFilter('All Status');
                    setCurrentPage(1);
                },
            });
        }
        return chips;
    }, [textCommitted, rangeFilters, statusFilter]);

    const activeFilterCount = filterChips.length;

    const clearAllFilters = () => {
        setTextDraft({
            search: '',
            full_name: '',
            designation: '',
            skill: '',
            notice_period: '',
        });
        setTextCommitted({
            search: '',
            full_name: '',
            designation: '',
            skill: '',
            notice_period: '',
        });
        setRangeFilters({
            years_exp_min: '',
            years_exp_max: '',
            current_ctc_min: '',
            current_ctc_max: '',
            expected_ctc_min: '',
            expected_ctc_max: '',
            expected_joining_from: '',
            expected_joining_to: '',
        });
        setStatusFilter('All Status');
        setCurrentPage(1);
    };

    useEffect(() => {
        if (!filtersPanelOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setFiltersPanelOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [filtersPanelOpen]);

    useEffect(() => {
        const mq = window.matchMedia('(max-width: 767px)');
        const sync = () => setIsOverlayFiltersMode(mq.matches);
        sync();
        mq.addEventListener('change', sync);
        return () => mq.removeEventListener('change', sync);
    }, []);

    useEffect(() => {
        if (!filtersPanelOpen || !isOverlayFiltersMode) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = prev;
        };
    }, [filtersPanelOpen, isOverlayFiltersMode]);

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
            const { page: _p, ...rest } = buildCandidateApiParams(
                textCommitted,
                rangeFilters,
                statusFilter,
                currentPage,
            );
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
    const TH = 'px-4 py-3 text-sm font-semibold text-blue-700 uppercase tracking-wide whitespace-nowrap';
    const INLINE_INPUT = 'h-8 w-full min-w-0 max-w-full rounded-lg border border-purple-200 bg-white px-2.5 text-[12px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400';
    const INLINE_SELECT = 'h-8 w-full min-w-0 max-w-full rounded-lg border border-purple-200 bg-white px-2.5 text-[12px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400';
    const EDITABLE_CELL = 'cursor-text';

    return (
        <div className="flex h-full min-h-0 max-h-full w-full flex-col overflow-hidden bg-[#F9FAFB]">
            {/* Main column: title, then card + drawer row share one height band */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                {/* ── Page Header — Add Candidate top-right (reference layout above table card) ── */}
                <div className="flex shrink-0 items-center justify-between gap-4 pt-2 pb-4">
                    <div className="min-w-0">
                        <h1 className="text-[26px] font-bold text-[#31115F] leading-tight">Candidates</h1>
                        <p className="text-[13px] text-gray-400 mt-0.5">Manage and track all candidate applications</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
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
                            className="inline-flex cursor-pointer shrink-0 items-center gap-2 rounded-xl border border-gray-200 bg-blue-400 px-5 py-2.5 text-sm font-semibold text-gray-700 shadow-sm transition-colors hover:bg-gray-50"
                        >
                            <Upload className="h-4 w-4" aria-hidden />
                            Bulk Upload
                        </label>
                        <button
                            type="button"
                            onClick={openAddCandidateModal}
                            className="inline-flex shrink-0 items-center gap-2 px-5 py-2.5 bg-[#7C3AED] hover:bg-purple-700 text-white text-sm font-semibold rounded-xl shadow-sm shadow-purple-200 transition-colors"
                        >
                            <Plus className="h-4 w-4" />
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
                        {filtersPanelOpen ? (
                            <>
                                <div
                                    className="fixed inset-0 z-[60] bg-black/40 md:hidden"
                                    aria-hidden
                                    onClick={() => setFiltersPanelOpen(false)}
                                />
                                <aside
                                    id="candidates-filter-panel"
                                    className={cn(
                                        'flex min-h-0 flex-col border-gray-100 bg-[#FAFBFC]',
                                        'fixed inset-y-0 left-0 z-[70] w-[min(100vw-1rem,320px)] border-r shadow-xl',
                                        'md:relative md:inset-auto md:z-auto md:h-auto md:w-[260px] md:max-w-[min(260px,32vw)] md:shrink-0 md:shadow-none',
                                    )}
                                >
                                    <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-3 py-2.5 sm:px-4">
                                        <h2 className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                                            Filters
                                        </h2>
                                        <button
                                            type="button"
                                            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
                                            aria-label="Close filters"
                                            onClick={() => setFiltersPanelOpen(false)}
                                        >
                                            <X className="h-4 w-4" />
                                        </button>
                                    </div>
                                    <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3">
                                        <CandidatesFilterFacets
                                            textDraft={textDraft}
                                            setTextDraft={setTextDraft}
                                            rangeFilters={rangeFilters}
                                            updateRange={updateRange}
                                            statusFilter={statusFilter}
                                            onStatusChange={(v) => {
                                                setStatusFilter(v);
                                                setCurrentPage(1);
                                            }}
                                        />
                                    </div>
                                </aside>
                            </>
                        ) : null}
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                            <div className="shrink-0 border-b border-gray-100 px-3 py-3 sm:px-4">
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                    <div className="relative min-w-0 flex-1 basis-[min(100%,12rem)] max-w-lg">
                                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                                        <input
                                            type="text"
                                            placeholder="Search name, email, company, skills…"
                                            className="h-8 w-full rounded-lg border border-gray-200 bg-gray-50 pl-8 pr-3 text-[12px] text-gray-900 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={textDraft.search}
                                            onChange={(e) => setTextDraft((d) => ({ ...d, search: e.target.value }))}
                                        />
                                    </div>
                                    <p className="hidden shrink-0 text-[12px] text-gray-500 lg:block">
                                        Showing{' '}
                                        <span className="font-semibold text-gray-700">
                                            {rangeStart}
                                            {totalCount > 0 ? `–${rangeEnd}` : ''}
                                        </span>{' '}
                                        of <span className="font-semibold text-gray-700">{totalCount}</span>
                                    </p>
                                    <div className="ml-auto flex shrink-0 items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setFiltersPanelOpen((open) => !open)}
                                            className={cn(
                                                'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                                                filtersPanelOpen
                                                    ? 'border-purple-300 bg-purple-50 text-purple-800'
                                                    : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
                                            )}
                                            aria-expanded={filtersPanelOpen}
                                            aria-controls="candidates-filter-panel"
                                            aria-haspopup={isOverlayFiltersMode ? 'dialog' : undefined}
                                        >
                                            <Filter className="h-3.5 w-3.5" />
                                            Filters
                                            {activeFilterCount > 0 ? (
                                                <span className="min-w-[1.125rem] rounded-full bg-[#7C3AED] px-1 text-center text-[10px] font-bold leading-tight text-white">
                                                    {activeFilterCount}
                                                </span>
                                            ) : null}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => void handleExportCsv()}
                                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-medium text-gray-600 transition-colors hover:bg-gray-50"
                                        >
                                            <Download className="h-3.5 w-3.5" />
                                            Export
                                        </button>
                                    </div>
                                </div>
                                {filterChips.length > 0 ? (
                                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-dashed border-gray-100 pt-3">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                                            Applied
                                        </span>
                                        {filterChips.map((chip) => (
                                            <span
                                                key={chip.id}
                                                className="inline-flex max-w-full items-center gap-1 rounded-full border border-purple-200 bg-purple-50 pl-2.5 pr-1 py-0.5 text-[11px] font-medium text-purple-900"
                                            >
                                                <span className="min-w-0 truncate">{chip.label}</span>
                                                <button
                                                    type="button"
                                                    className="shrink-0 rounded-full p-0.5 text-purple-600 hover:bg-purple-100"
                                                    title={`Remove ${chip.label}`}
                                                    aria-label={`Remove filter ${chip.label}`}
                                                    onClick={() => chip.onRemove()}
                                                >
                                                    <X className="h-3 w-3" />
                                                </button>
                                            </span>
                                        ))}
                                        <button
                                            type="button"
                                            onClick={clearAllFilters}
                                            className="text-[11px] font-semibold text-purple-600 hover:underline"
                                        >
                                            Clear all
                                        </button>
                                    </div>
                                ) : null}
                            </div>

                    {selectedCount > 0 ? (
                        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-100 bg-purple-50 px-3 py-2">
                            <span className="text-sm font-semibold text-purple-800">
                                {selectedCount} candidate{selectedCount === 1 ? '' : 's'} selected
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={downloadSelectedResumes}
                                    disabled={isDownloadingResumes}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-60"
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
                                    onWhatsApp={openWhatsAppPlaceholder}
                                />
                                <button
                                    type="button"
                                    onClick={clearSelection}
                                    disabled={isDownloadingResumes}
                                    className="rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 transition hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    Clear Selection
                                </button>
                            </div>
                        </div>
                    ) : null}

                    {/* Table — fills remaining card height (same vertical band as contact panel) */}
                    <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                        <table className="w-full text-sm text-left table-auto min-w-[2200px]">
                            <thead className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                                <tr className="border-b border-gray-100">
                                    <th className={`${TH} min-w-[44px] text-center`}>
                                        <input
                                            ref={selectAllCheckboxRef}
                                            type="checkbox"
                                            checked={allVisibleSelected}
                                            aria-checked={allVisibleSelected ? 'true' : someVisibleSelected ? 'mixed' : 'false'}
                                            disabled={visibleCandidateIds.length === 0}
                                            onChange={toggleVisibleSelection}
                                            className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                                            title="Select visible candidates"
                                        />
                                    </th>
                                    <th className={`${TH} min-w-[180px]`}>Full Name</th>
                                    <th className={`${TH} min-w-[100px]`}>Status</th>
                                    <th className={`${TH} min-w-[120px]`}>Job Applied For</th>
                                    <th className={`${TH} min-w-[120px]`}>Industry Desig.</th>
                                    <th className={`${TH} min-w-[100px]`}>Phone</th>
                                    <th className={`${TH} min-w-[120px]`}>Current Title</th>
                                    <th className={`${TH} min-w-[120px]`}>Current Desig.</th>
                                    <th className={`${TH} min-w-[120px]`}>Company</th>
                                    <th className={`${TH} min-w-[100px]`}>Location</th>
                                    <th className={`${TH} min-w-[100px]`}>Pref. Location</th>
                                    <th className={`${TH} min-w-[70px]`}>Source</th>
                                    <th className={`${TH} min-w-[70px]`}>Yrs Exp</th>
                                    <th className={`${TH} min-w-[100px]`}>Interviews</th>
                                    <th className={`${TH} min-w-[100px]`}>Date Applied</th>
                                    <th className={`${TH} min-w-[110px]`}>Skills</th>
                                    <th className={`${TH} min-w-[90px]`}>Tags</th>
                                    <th className={`${TH} min-w-[90px]`}>Notice</th>
                                    <th className={`${TH} min-w-[80px]`}>Curr CTC</th>
                                    <th className={`${TH} min-w-[80px]`}>Exp. CTC</th>
                                    <th className={`${TH} min-w-[100px]`}>Exp. Joining</th>
                                    <th className={`${TH} min-w-[56px] text-center`}>Resume</th>
                                    <th className={`${TH} min-w-[56px] text-center`}>Offer</th>
                                    <th
                                        className={`${TH} text-right min-w-[140px] pr-3 sticky right-0 top-0 z-30 border-l border-gray-200 bg-gray-50/95 backdrop-blur-sm shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.12)]`}
                                    >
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
                                                <button onClick={openAddCandidateModal} className="mt-2 px-4 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition">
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
                                                        ? 'bg-purple-50/80'
                                                        : isRowActive
                                                            ? 'bg-purple-50/80 border-l-2 border-l-purple-500'
                                                            : 'bg-white hover:bg-purple-50/40 border-l-2 border-l-transparent'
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
                                                        className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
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
                                                                    className="font-semibold text-[#31115F] text-[13px] leading-snug group-hover:text-purple-700 transition-colors truncate max-w-[180px]"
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
                                                            <input
                                                                type="text"
                                                                value={inlineDraft.current_location}
                                                                onChange={(e) => updateInlineDraft('current_location', e.target.value)}
                                                                onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                onClick={(e) => e.stopPropagation()}
                                                                className={INLINE_INPUT}
                                                                placeholder="Location"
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
                                                            <input
                                                                type="text"
                                                                value={inlineDraft.preferred_location}
                                                                onChange={(e) => updateInlineDraft('preferred_location', e.target.value)}
                                                                onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                onClick={(e) => e.stopPropagation()}
                                                                className={INLINE_INPUT}
                                                                placeholder="Preferred location"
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
                                                                {SOURCE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                                            </select>
                                                            {renderInlineEditControls(candidate, 'source')}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] text-gray-500">
                                                            {candidate.source ? (SOURCE_LABELS[candidate.source.toLowerCase()] ?? candidate.source) : '—'}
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
                                                    <DocumentOpenButton href={candidate.resume} title="Open resume">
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
                                                            ? 'bg-purple-50'
                                                            : isRowActive
                                                                ? 'bg-purple-50'
                                                                : 'bg-white group-hover:bg-purple-50/50'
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
                                                            className="p-1.5 rounded-md text-purple-500 hover:bg-purple-100 transition-colors"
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
                    <div className="flex shrink-0 items-center justify-between border-t border-gray-100 bg-white px-4 py-3">
                        <p className="text-[12px] text-gray-500">
                            Showing{' '}
                            <span className="font-semibold text-gray-700">
                                {rangeStart}
                                {totalCount > 0 ? `–${rangeEnd}` : ''}
                            </span>{' '}
                            of <span className="font-semibold text-gray-700">{totalCount}</span> candidates
                        </p>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                disabled={currentPage === 1 || isLoading || isFetching}
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                className="h-7 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                            >
                                Previous
                            </button>
                            {(() => {
                                const maxBtns = 7;
                                let start = Math.max(1, currentPage - Math.floor(maxBtns / 2));
                                const end = Math.min(totalPages, start + maxBtns - 1);
                                if (end - start < maxBtns - 1) start = Math.max(1, end - maxBtns + 1);
                                const pages: number[] = [];
                                for (let p = start; p <= end; p++) pages.push(p);
                                return pages.map((page) => (
                                    <button
                                        type="button"
                                        key={page}
                                        disabled={isLoading || isFetching}
                                        onClick={() => setCurrentPage(page)}
                                        className={`flex h-7 w-7 items-center justify-center rounded-lg text-[12px] font-bold transition-colors ${
                                            page === currentPage
                                                ? 'bg-[#7C3AED] text-white'
                                                : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                                        }`}
                                    >
                                        {page}
                                    </button>
                                ));
                            })()}
                            <button
                                type="button"
                                disabled={currentPage === totalPages || isLoading || isFetching}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                className="h-7 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                            >
                                Next
                            </button>
                        </div>
                    </div>
                    </div>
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
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => setShowDeleteModal(null)}>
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
                            <button onClick={handleDelete} className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition">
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
