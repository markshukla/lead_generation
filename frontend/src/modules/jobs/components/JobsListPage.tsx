'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
    Search,
    ChevronDown,
    ChevronRight,
    Building2,
    Briefcase,
    Users,
    Calendar,
    Plus,
    X,
    FileEdit,
    Check,
    Loader2,
    Upload,
    Eye,
    Trash2,
    ExternalLink,
    Archive,
    ArchiveRestore,
    FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { LocationSuggestInput } from '@/components/ui/LocationSuggestInput';
import { StatusDropdown } from '@/components/ui/StatusDropdown';
import { jobCompanyKey, isJobArchived, areAllJobsArchived } from '@/modules/jobs/archive/jobsArchive';
import { useJobsArchiveActions } from '@/modules/jobs/hooks/useJobsArchive';
import { jobsService, Job, CreateJobPayload, type JobCompanyGroup, type JobOwner, type JobWritablePayload } from '@/modules/jobs/services/jobsService';
import {
    formatOwnerOptionLabel,
    getJobOwnerDisplayFromJob,
} from '@/modules/jobs/jobOwnerDisplay';
import { JobBestMatchesModal } from '@/modules/jobs/components/JobBestMatchesModal';
import { JobNotesCell } from '@/modules/jobs/components/JobNotesCell';
import { JobNotesModal } from '@/modules/jobs/components/JobNotesModal';
import { JobReferLinksCell } from '@/modules/jobs/components/JobReferLinksCell';
import { JobReferLinksEditor, validateJobReferLinksList } from '@/modules/jobs/components/JobReferLinksEditor';
import { JobReferLinksModal } from '@/modules/jobs/components/JobReferLinksModal';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { API_ROUTES } from '@/services/apiRoutes';
import { RelatedJobOpeningsModal } from '@/modules/jobs/components/RelatedJobOpeningsModal';
import { getRelatedJobOpenings } from '@/modules/jobs/jobOpeningsUtils';
import {
    compareJobsByActivityAt,
    compareJobsByActivityAtDesc,
    isDefaultJobsActivitySort,
    newestJobByActivityAt,
    newestJobByCreatedAt,
    sortJobGroupEntries,
    sortJobsByActivityDesc,
} from '@/modules/jobs/utils/jobsListSort';
import { companiesService } from '@/modules/companies/services/companiesService';
import { syncActiveCompanyId } from '@/lib/companyContext';
import { apiClient } from '@/services/apiClient';
import { leadsService } from '@/modules/leads/services/leadsService';
import { useProfile } from '@/hooks/useProfile';
import { buildFormErrorsFromApiError, getApiError } from '@/lib/apiUtils';
import { TablePagination } from '@/components/ui/TablePagination';
import { cn } from '@/lib/utils';
import {
    TABLE_ACTIONS_HEAD_CLASS,
    TABLE_HEAD_CELL_CLASS,
    TABLE_HEADER_BORDER_CLASS,
    TABLE_HEADER_CLASS,
    TableSortHeader,
    cycleTableSort,
    type TableSortState,
} from '@/shared/table';
import { toast } from 'sonner';
import { useBulkNotesPreview } from '@/modules/notes/hooks/useBulkNotesPreview';
import { useUploadLimits } from '@/hooks/useResumeUploadLimits';
import { validateJdFileSize } from '@/modules/jobs/utils/jdUploadValidation';
import {
    buildEmbeddedDocumentPreview,
    openDocumentInNewTab,
    pdfPreviewIframeSrc,
    resolveMediaUrl,
} from '@/modules/candidates/utils/documentPreview';
import type { JobsListPageConfig } from '@/modules/jobs/jobsListPageConfig';

const JOB_TYPE_OPTIONS = [
    { value: 'full_time', label: 'Full Time' },
    { value: 'part_time', label: 'Part Time' },
    { value: 'contract', label: 'Contract' },
    { value: 'remote', label: 'Remote' },
];

const JOB_STATUS_OPTIONS = [
    { value: 'open', label: 'Open' },
    { value: 'closed', label: 'Closed' },
    { value: 'on_hold', label: 'On Hold' },
    { value: 'draft', label: 'Draft' },
];

const JOB_TYPE_VALUE_SET = new Set(JOB_TYPE_OPTIONS.map((o) => o.value));
const JOB_STATUS_VALUE_SET = new Set(JOB_STATUS_OPTIONS.map((o) => o.value));

function coerceJobType(value: string | undefined): string {
    const v = String(value ?? '').trim();
    return JOB_TYPE_VALUE_SET.has(v) ? v : 'full_time';
}

function coerceJobStatus(value: string | undefined): string {
    const v = String(value ?? '').trim();
    return JOB_STATUS_VALUE_SET.has(v) ? v : 'open';
}

const JD_ACCEPT =
    '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

/** Debounced paste-JD parsing (Post New Job modal). */
const JD_PASTE_PARSE_MIN_CHARS = 40;
const JD_PASTE_DEBOUNCE_MS = 700;

/** Form fields in Post New Job modal that have dedicated inline error UI */
const POST_JOB_MODAL_INLINE_ERROR_KEYS = new Set([
    'lead',
    'client_job_designation',
    'industry_designation',
    'job_location',
    'job_type',
    'status',
    'salary_min',
    'salary_max',
    'salary_currency',
    'experience_min',
    'experience_max',
    'client_job_id',
    'owner_id',
    'jd_description',
    'mandatory_skills',
    'optional_skills',
    'key_responsibilities',
    'job_refer_links',
]);

/** Form keys JD parse may suggest; edits to these are preserved on subsequent parses. */
const JD_AUTOFILL_KEY_SET = new Set<string>([
    'client_job_designation',
    'industry_designation',
    'salary_currency',
    'job_location',
    'job_type',
    'status',
    'client_job_id',
    'salary_min',
    'salary_max',
    'experience_min',
    'experience_max',
    'tags',
    'mandatory_skills',
    'optional_skills',
    'key_responsibilities',
]);

interface LeadOption {
    id: number;
    first_name?: string | null;
    last_name?: string | null;
    company_name?: string | null;
}

const getInitials = (name: string) => {
    const parts = String(name || '').trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
};

function jobTitleGroupKey(job: Job): string {
    return (job.client_job_designation ?? job.industry_designation)?.trim() || 'Untitled role';
}

/** Composite key for job-title groups under a company (unit separator unlikely in names). */
function jobTitleCompositeKey(company: string, title: string): string {
    return `${company}\u001f${title}`;
}

const formatJobUpdatedAt = (dateStr?: string) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
};

const JOBS_LIST_UPDATED_SORT_KEY = 'updated_at';
const JOBS_LIST_ACTIVITY_SORT_KEY = 'last_activity_at';

function jobListActivityDisplayAt(job: Job): string | undefined {
    return job.last_activity_at ?? job.updated_at;
}

const formatJobType = (type?: string) => {
    if (!type) return '—';
    const opt = JOB_TYPE_OPTIONS.find((o) => o.value === type);
    return opt?.label ?? type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const formatJobStatus = (status?: string) => {
    if (!status) return '—';
    const opt = JOB_STATUS_OPTIONS.find((o) => o.value === status);
    return opt?.label ?? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const formatJobOwner = (job: Job) => getJobOwnerDisplayFromJob(job).compactLabel;

const formatSalaryAmount = (value: number | undefined, currency?: string) => {
    if (value == null) return '—';
    const cur = (currency || '').trim();
    const formatted = typeof value === 'number' ? value.toLocaleString() : String(value);
    return cur ? `${cur} ${formatted}` : formatted;
};

/** Min–max years from job posting (matches job detail wording). */
const formatJobExperienceYears = (job: Job) => {
    const min = job.experience_min;
    const max = job.experience_max;
    if (min == null && max == null) return '—';
    if (min != null && max != null) return `${min} – ${max}`;
    if (min != null) return `${min}+`;
    if (max != null) return `Up to ${max}`;
    return '—';
};

type JobsTableGroupBy = 'company' | 'job_title';

type JobsArchiveConfirmState =
    | { kind: 'archive-company'; companyKey: string; jobIds: number[] }
    | { kind: 'restore-company'; companyKey: string; jobIds: number[] }
    | { kind: 'archive-job'; jobId: number }
    | { kind: 'restore-job'; jobId: number }
    | { kind: 'archive-title-group'; jobIds: number[] }
    | { kind: 'restore-title-group'; jobIds: number[] };

const ACTION_CELL_BASE =
    'sticky right-0 z-20 whitespace-nowrap border-l border-gray-100 py-2 pl-3 pr-4 text-right shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.1)]';
const ACTION_BTN =
    'inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400';

type InlineJobField = 'client_job_designation' | 'job_location' | 'job_type' | 'status';

type InlineJobDraft = {
    client_job_designation: string;
    job_location: string;
    job_type: string;
    status: string;
};

function normalizeStringList(values: string[] | undefined | null): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const value of values ?? []) {
        const cleaned = String(value || '').trim().replace(/\s+/g, ' ');
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(cleaned);
    }
    return out;
}

function safeJobReferLinksForForm(values: string[] | undefined | null): string[] {
    try {
        return validateJobReferLinksList(values ?? []);
    } catch {
        return [];
    }
}

function splitPlainTextList(value: string): string[] {
    return value.split(/\r?\n/);
}

function PlainTextListInput({
    label,
    recommended,
    value,
    placeholder,
    helpText,
    onChange,
}: {
    label: string;
    recommended?: boolean;
    value: string[];
    placeholder: string;
    helpText?: string;
    onChange: (next: string[]) => void;
}) {
    const textValue = (value ?? []).join('\n');

    return (
        <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-gray-600">
                {label}
                {recommended && <span className="text-red-500">*</span>}
            </label>
            <textarea
                value={textValue}
                onChange={(e) => onChange(splitPlainTextList(e.target.value))}
                onBlur={(e) => onChange(normalizeStringList(splitPlainTextList(e.target.value)))}
                placeholder={placeholder}
                rows={6}
                className="min-h-[132px] w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {helpText && <p className="mt-1 text-[11px] text-gray-500">{helpText}</p>}
        </div>
    );
}

function DynamicListInput({
    label,
    value,
    placeholder,
    onChange,
}: {
    label: string;
    value: string[];
    placeholder: string;
    onChange: (next: string[]) => void;
}) {
    const rows = value.length ? value : [''];
    const updateRow = (index: number, nextValue: string) => {
        const next = [...rows];
        next[index] = nextValue;
        onChange(next);
    };
    const normalizeRows = () => onChange(normalizeStringList(rows));

    return (
        <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">{label}</label>
            <div className="space-y-2">
                {rows.map((item, index) => (
                    <div key={index} className="flex items-start gap-2">
                        <textarea
                            value={item}
                            onChange={(e) => updateRow(index, e.target.value)}
                            onBlur={normalizeRows}
                            placeholder={placeholder}
                            rows={2}
                            className="min-h-[52px] flex-1 resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                            type="button"
                            onClick={() => onChange(rows.filter((_, i) => i !== index))}
                            className="mt-1 rounded-lg border border-gray-200 bg-white p-2 text-gray-400 hover:bg-gray-50 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                            aria-label="Remove responsibility"
                        >
                            <X className="h-4 w-4" aria-hidden />
                        </button>
                    </div>
                ))}
                <button
                    type="button"
                    onClick={() => onChange([...normalizeStringList(rows), ''])}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    Add responsibility
                </button>
            </div>
        </div>
    );
}

function buildInlineJobDraft(job: Job): InlineJobDraft {
    return {
        client_job_designation: job.client_job_designation ?? job.industry_designation ?? '',
        job_location: job.job_location ?? '',
        job_type: job.job_type ?? 'full_time',
        status: job.status ?? 'open',
    };
}

// ─── Post New Job Modal ─────────────────────────────────────────────────────
function PostNewJobModal({
    onClose,
    onSuccess,
    initialData,
    preselectedLeadId,
}: {
    onClose: () => void;
    onSuccess: (job: Job) => void;
    initialData?: Job | null;
    preselectedLeadId?: number;
}) {
    const router = useRouter();
    const { profile, loading: profileLoading } = useProfile();
    const [leads, setLeads] = useState<LeadOption[]>([]);
    const [leadsLoading, setLeadsLoading] = useState(true);
    const [ownerOptions, setOwnerOptions] = useState<JobOwner[]>([]);
    const [ownersLoading, setOwnersLoading] = useState(true);
    const [form, setForm] = useState<CreateJobPayload & { lead: number }>({
        lead: initialData?.lead_id ?? 0,
        owner_id: initialData?.owner?.id ?? undefined,
        client_job_id: initialData?.client_job_id ?? undefined,
        client_job_designation: initialData?.client_job_designation ?? '',
        industry_designation: initialData?.industry_designation ?? '',
        salary_min: initialData?.salary_min ?? undefined,
        salary_max: initialData?.salary_max ?? undefined,
        salary_currency: initialData?.salary_currency ?? '',
        experience_min: initialData?.experience_min ?? undefined,
        experience_max: initialData?.experience_max ?? undefined,
        job_location: initialData?.job_location ?? '',
        job_type: initialData?.job_type ?? 'full_time',
        status: initialData?.status ?? 'open',
        tags: initialData?.tags ?? [],
        mandatory_skills: normalizeStringList(initialData?.mandatory_skills),
        optional_skills: normalizeStringList(initialData?.optional_skills),
        key_responsibilities: normalizeStringList(initialData?.key_responsibilities),
        job_refer_links: safeJobReferLinksForForm(initialData?.job_refer_links),
    });
    const [jdFile, setJdFile] = useState<File | null>(null);
    const [jdInputKey, setJdInputKey] = useState(0);
    const [clearSavedJd, setClearSavedJd] = useState(false);
    const [jdParsing, setJdParsing] = useState(false);
    const [jdParseMessage, setJdParseMessage] = useState('');
    const jdInputRef = useRef<HTMLInputElement>(null);
    const jdPreviewRevokeRef = useRef<(() => void) | null>(null);
    const [jdPreviewUrl, setJdPreviewUrl] = useState<string | null>(null);
    /** Sandboxed iframe for HTML previews (DOCX/TXT); native PDF viewer needs no sandbox. */
    const [jdPreviewSandboxed, setJdPreviewSandboxed] = useState(false);
    const [jdPreviewLoading, setJdPreviewLoading] = useState(false);
    const [jdInputMode, setJdInputMode] = useState<'upload' | 'paste'>('upload');
    const [pastedJdText, setPastedJdText] = useState('');
    const [pasteParsing, setPasteParsing] = useState(false);
    const pasteParseAbortRef = useRef<AbortController | null>(null);
    /** Recruiter-edited autofill keys are not overwritten by later JD parses (until new file upload or “Apply suggestions”). */
    const userJdAutofillLocksRef = useRef<Set<string>>(new Set());
    const lastJdSuggestedFieldsRef = useRef<Partial<CreateJobPayload>>({});
    const [jdAutofillSkippedCount, setJdAutofillSkippedCount] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const { data: uploadLimits } = useUploadLimits();

    useEffect(() => {
        async function loadLeads() {
            setLeadsLoading(true);
            try {
                const list = await leadsService.getAllLeads();
                setLeads(list);
            } catch {
                setLeads([]);
            } finally {
                setLeadsLoading(false);
            }
        }
        loadLeads();
    }, []);

    useEffect(() => {
        if (profileLoading) return;

        async function loadOwners() {
            setOwnersLoading(true);
            try {
                syncActiveCompanyId(profile?.companies);
                const members = await companiesService.getMembers();
                const users = (members ?? [])
                    .map((member) => member.user)
                    .filter((user): user is JobOwner => Boolean(user?.id));
                setOwnerOptions(users);
            } catch (error) {
                console.error('Failed to load Job Owners', error);
                toast.error('Unable to load Job Owners. Please refresh and try again.');
                setOwnerOptions([]);
            } finally {
                setOwnersLoading(false);
            }
        }
        loadOwners();
    }, [profileLoading, profile?.companies]);

    const defaultOwnerAppliedRef = useRef(false);
    useEffect(() => {
        if (ownersLoading || defaultOwnerAppliedRef.current || initialData?.owner?.id) return;
        if (ownerOptions.length === 0) return;
        defaultOwnerAppliedRef.current = true;
        const profileId =
            profile?.id != null && profile.id !== ''
                ? Number(profile.id)
                : undefined;
        const preferred =
            (profileId && !Number.isNaN(profileId)
                ? ownerOptions.find((user) => user.id === profileId)
                : undefined) ?? ownerOptions[0];
        if (preferred) {
            setForm((prev) => (prev.owner_id ? prev : { ...prev, owner_id: preferred.id }));
        }
    }, [ownersLoading, ownerOptions, initialData?.owner?.id, profile?.id]);

    const preselectedAppliedRef = useRef(false);
    useEffect(() => {
        if (!preselectedLeadId || preselectedAppliedRef.current || leadsLoading) return;
        preselectedAppliedRef.current = true;
        setForm((prev) => ({ ...prev, lead: preselectedLeadId }));
    }, [preselectedLeadId, leadsLoading]);

    useEffect(() => {
        setForm({
            lead: initialData?.lead_id ?? 0,
            owner_id: initialData?.owner?.id ?? undefined,
            client_job_id: initialData?.client_job_id ?? undefined,
            client_job_designation: initialData?.client_job_designation ?? '',
            industry_designation: initialData?.industry_designation ?? '',
            salary_min: initialData?.salary_min ?? undefined,
            salary_max: initialData?.salary_max ?? undefined,
            salary_currency: initialData?.salary_currency ?? '',
            experience_min: initialData?.experience_min ?? undefined,
            experience_max: initialData?.experience_max ?? undefined,
            job_location: initialData?.job_location ?? '',
            job_type: initialData?.job_type ?? 'full_time',
            status: initialData?.status ?? 'open',
            tags: initialData?.tags ?? [],
            mandatory_skills: normalizeStringList(initialData?.mandatory_skills),
            optional_skills: normalizeStringList(initialData?.optional_skills),
            key_responsibilities: normalizeStringList(initialData?.key_responsibilities),
            job_refer_links: safeJobReferLinksForForm(initialData?.job_refer_links),
        });
        setJdFile(null);
        setClearSavedJd(false);
        setJdParseMessage('');
        setJdInputKey((key) => key + 1);
        setErrors({});
        jdPreviewRevokeRef.current?.();
        jdPreviewRevokeRef.current = null;
        setJdPreviewUrl(null);
        setJdPreviewSandboxed(false);
        setJdPreviewLoading(false);
        setJdInputMode('upload');
        setPastedJdText('');
        setPasteParsing(false);
        pasteParseAbortRef.current?.abort();
        userJdAutofillLocksRef.current.clear();
        lastJdSuggestedFieldsRef.current = {};
        setJdAutofillSkippedCount(0);
        defaultOwnerAppliedRef.current = false;
    }, [initialData]);

    const dismissJdPreview = useCallback(() => {
        jdPreviewRevokeRef.current?.();
        jdPreviewRevokeRef.current = null;
        setJdPreviewUrl(null);
        setJdPreviewSandboxed(false);
        setJdPreviewLoading(false);
    }, []);

    useEffect(
        () => () => {
            jdPreviewRevokeRef.current?.();
        },
        [],
    );

    const upd = (k: keyof typeof form, v: string | number | string[] | undefined) => {
        if (JD_AUTOFILL_KEY_SET.has(String(k))) {
            userJdAutofillLocksRef.current.add(String(k));
        }
        setForm((p) => ({ ...p, [k]: v }));
        setErrors((p) => ({ ...p, [k]: '' }));
    };

    const mergeJdAutofillFields = useCallback((fields: Partial<CreateJobPayload>, opts?: { force?: boolean }): number => {
        lastJdSuggestedFieldsRef.current = { ...fields };
        const force = opts?.force ?? false;
        const locks = userJdAutofillLocksRef.current;

        const textKeys: (keyof CreateJobPayload)[] = [
            'client_job_designation',
            'industry_designation',
            'salary_currency',
            'job_location',
            'job_type',
            'status',
        ];
        const numberKeys: (keyof CreateJobPayload)[] = [
            'client_job_id',
            'salary_min',
            'salary_max',
            'experience_min',
            'experience_max',
        ];
        const arrayKeys: (keyof CreateJobPayload)[] = [
            'tags',
            'mandatory_skills',
            'optional_skills',
            'key_responsibilities',
        ];

        let skipped = 0;
        if (!force) {
            for (const key of textKeys) {
                const value = fields[key];
                if (typeof value === 'string' && value.trim() && locks.has(String(key))) {
                    skipped += 1;
                }
            }
            for (const key of numberKeys) {
                const value = fields[key];
                if (typeof value === 'number' && Number.isFinite(value) && locks.has(String(key))) {
                    skipped += 1;
                }
            }
            for (const key of arrayKeys) {
                const value = fields[key];
                if (Array.isArray(value) && value.length && locks.has(String(key))) {
                    skipped += 1;
                }
            }
        }

        setJdAutofillSkippedCount(force ? 0 : skipped);

        setForm((prev) => {
            const next = { ...prev };

            for (const key of textKeys) {
                const value = fields[key];
                if (typeof value === 'string' && value.trim()) {
                    if (force || !locks.has(String(key))) {
                        let v = value;
                        if (key === 'job_type') v = coerceJobType(v);
                        if (key === 'status') v = coerceJobStatus(v);
                        next[key] = v as never;
                    }
                }
            }
            for (const key of numberKeys) {
                const value = fields[key];
                if (typeof value === 'number' && Number.isFinite(value)) {
                    if (force || !locks.has(String(key))) {
                        next[key] = value as never;
                    }
                }
            }
            for (const key of arrayKeys) {
                const value = fields[key];
                if (Array.isArray(value) && (value.length || force)) {
                    if (force || !locks.has(String(key))) {
                        next[key] = normalizeStringList(value) as never;
                    }
                }
            }
            return next;
        });

        return skipped;
    }, []);

    const applyLatestJdSuggestions = useCallback(() => {
        const latest = lastJdSuggestedFieldsRef.current;
        if (!latest || !Object.keys(latest).length) {
            return;
        }
        userJdAutofillLocksRef.current.clear();
        mergeJdAutofillFields(latest, { force: true });
        setJdParseMessage('Applied latest parser suggestions to all fields.');
    }, [mergeJdAutofillFields]);

    const handleJdFileSelected = async (file: File | null) => {
        if (!file) return;
        const sizeError = validateJdFileSize(file, uploadLimits);
        if (sizeError) {
            setErrors((p) => ({ ...p, jd_description: sizeError }));
            setJdInputKey((key) => key + 1);
            return;
        }
        userJdAutofillLocksRef.current.clear();
        setJdAutofillSkippedCount(0);
        setJdFile(file);
        setClearSavedJd(false);
        setJdParseMessage('');
        setErrors((p) => ({ ...p, jd_description: '' }));
        setJdParsing(true);
        try {
            const result = await jobsService.parseJobDescription(file);
            mergeJdAutofillFields(result.fields);
            const warning = result.warnings[0];
            setJdParseMessage(
                warning
                    ? warning
                    : Object.keys(result.fields).length
                        ? 'JD parsed and fields auto-filled.'
                        : 'JD uploaded, but no fields were detected.',
            );
        } catch (err) {
            setJdFile(null);
            setJdInputKey((key) => key + 1);
            dismissJdPreview();
            setErrors((p) => ({
                ...p,
                jd_description: getApiError(err) || 'Failed to parse this job description.',
            }));
        } finally {
            setJdParsing(false);
        }
    };

    const savedJdHref = initialData?.jd_description && !clearSavedJd ? initialData.jd_description : null;
    const savedJdFetchUrl =
        initialData?.id && savedJdHref ? resolveMediaUrl(API_ROUTES.jobs.jdFile(initialData.id)) : null;

    const openJdPreview = useCallback(async () => {
        const hasSaved = Boolean(savedJdHref);
        if (!jdFile && !hasSaved) return;

        dismissJdPreview();
        setJdInputMode('upload');
        setJdPreviewLoading(true);

        try {
            const preview = await buildEmbeddedDocumentPreview({
                file: jdFile,
                savedHref: savedJdHref,
                savedAbsoluteUrl: savedJdFetchUrl ?? undefined,
            });
            jdPreviewRevokeRef.current = preview.revoke;
            setJdPreviewSandboxed(preview.sandboxed);
            setJdPreviewUrl(preview.url);
        } catch (err) {
            setErrors((p) => ({
                ...p,
                jd_description: getApiError(err) || 'Could not preview this document.',
            }));
        } finally {
            setJdPreviewLoading(false);
        }
    }, [dismissJdPreview, jdFile, savedJdFetchUrl, savedJdHref]);

    const openJdInNewTabFallback = useCallback(() => {
        void openDocumentInNewTab({
            file: jdFile,
            savedHref: savedJdHref,
            savedAbsoluteUrl: savedJdFetchUrl ?? undefined,
            prepareDownloadInPreviewTab: true,
        }).catch((err) => {
            setErrors((p) => ({
                ...p,
                jd_description: getApiError(err) || 'Could not open this document.',
            }));
        });
    }, [jdFile, savedJdFetchUrl, savedJdHref]);

    useEffect(() => {
        if (jdInputMode !== 'paste') {
            setPasteParsing(false);
            return;
        }
        const trimmed = pastedJdText.trim();
        if (trimmed.length < JD_PASTE_PARSE_MIN_CHARS) {
            setPasteParsing(false);
            return;
        }
        const t = window.setTimeout(() => {
            pasteParseAbortRef.current?.abort();
            const ac = new AbortController();
            pasteParseAbortRef.current = ac;
            setPasteParsing(true);
            setErrors((p) => ({ ...p, jd_description: '' }));
            void (async () => {
                try {
                    const result = await jobsService.parseJobDescriptionText(trimmed, { signal: ac.signal });
                    if (ac.signal.aborted) return;
                    const skipped = mergeJdAutofillFields(result.fields);
                    const warning = result.warnings[0];
                    setJdParseMessage(
                        warning
                            ? warning
                            : Object.keys(result.fields).length
                                ? skipped > 0
                                    ? `JD parsed; ${skipped} manually edited field(s) were preserved. Use “Apply parser suggestions” below to overwrite them with the latest parse.`
                                    : 'JD parsed and fields auto-filled.'
                                : 'No fields detected yet — add more detail.',
                    );
                } catch (err) {
                    if (ac.signal.aborted) return;
                    setErrors((p) => ({
                        ...p,
                        jd_description: getApiError(err) || 'Failed to parse pasted text.',
                    }));
                    setJdParseMessage('');
                } finally {
                    if (!ac.signal.aborted) {
                        setPasteParsing(false);
                    }
                }
            })();
        }, JD_PASTE_DEBOUNCE_MS);
        return () => {
            window.clearTimeout(t);
        };
    }, [pastedJdText, jdInputMode, mergeJdAutofillFields]);

    useEffect(() => {
        const hasSaved = Boolean(savedJdHref);
        if (!jdFile && !hasSaved) {
            dismissJdPreview();
        }
    }, [dismissJdPreview, jdFile, savedJdHref]);

    const removeJdDocument = () => {
        dismissJdPreview();
        if (jdFile) {
            setJdFile(null);
            setJdInputKey((key) => key + 1);
            return;
        }
        if (initialData?.jd_description && !clearSavedJd) {
            setClearSavedJd(true);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (!form.lead) errs.lead = 'Please select a client';
        if (!form.owner_id) errs.owner_id = 'Please select a job owner';
        let referLinks: string[] = [];
        try {
            referLinks = validateJobReferLinksList(form.job_refer_links ?? []);
        } catch (err) {
            errs.job_refer_links =
                err instanceof Error ? err.message : 'Invalid job refer links.';
        }
        if (Object.keys(errs).length) {
            setErrors(errs);
            return;
        }
        setSubmitting(true);
        try {
            const isEdit = Boolean(initialData?.id);
            const payload: JobWritablePayload = {
                lead: form.lead,
                ...(form.owner_id ? { owner_id: form.owner_id } : {}),
                ...(isEdit
                    ? { client_job_id: form.client_job_id ?? null }
                    : form.client_job_id !== undefined && form.client_job_id !== null
                        ? { client_job_id: form.client_job_id }
                        : {}),
                client_job_designation: form.client_job_designation || undefined,
                industry_designation: form.industry_designation || undefined,
                salary_min: form.salary_min,
                salary_max: form.salary_max,
                salary_currency: form.salary_currency || undefined,
                experience_min: form.experience_min,
                experience_max: form.experience_max,
                job_location: form.job_location || undefined,
                job_type: coerceJobType(form.job_type),
                status: coerceJobStatus(form.status),
                tags: form.tags,
                mandatory_skills: normalizeStringList(form.mandatory_skills),
                optional_skills: normalizeStringList(form.optional_skills),
                key_responsibilities: normalizeStringList(form.key_responsibilities),
                job_refer_links: referLinks,
            };
            if (jdInputMode === 'paste') {
                const t = pastedJdText.trim();
                if (t) {
                    payload.jd_description = new File([pastedJdText], 'pasted-job-description.txt', {
                        type: 'text/plain;charset=utf-8',
                    });
                } else if (clearSavedJd) {
                    payload.jd_description = null;
                }
            } else if (jdFile) {
                payload.jd_description = jdFile;
            } else if (clearSavedJd) {
                payload.jd_description = null;
            }
            const saved = initialData?.id
                ? await jobsService.updateJob(initialData.id, payload)
                : await jobsService.createJob(payload);
            onSuccess(saved);
            onClose();
        } catch (err) {
            const fallback = `Failed to ${initialData ? 'update' : 'create'} job.`;
            const next = buildFormErrorsFromApiError(err, fallback);
            const specificKeys = Object.keys(next).filter((k) => k !== 'general');
            const lone = specificKeys.length === 1 ? specificKeys[0] : null;
            if (lone && !next.general && !POST_JOB_MODAL_INLINE_ERROR_KEYS.has(lone)) {
                next.general = getApiError(err) || fallback;
            }
            setErrors(next);
        } finally {
            setSubmitting(false);
        }
    };

    const inputCls = 'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500';
    const inputErrCls = 'w-full px-3 py-2.5 text-sm border border-red-400 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-red-400';
    const labelCls = 'block text-xs font-semibold text-gray-600 mb-1';
    const savedJdShowing = Boolean(initialData?.jd_description && !clearSavedJd && !jdFile);
    const hasUploadPreview = jdPreviewLoading || jdPreviewUrl !== null;
    const showJdSidePanel = hasUploadPreview || jdInputMode === 'paste';
    const jdDisplayName = jdFile?.name ?? (savedJdShowing ? initialData?.jd_description?.split('/').pop() : '');
    const canPreviewJd = Boolean(jdFile || savedJdShowing);

    return (
        <ModalBackdrop
            onClose={onClose}
            className={showJdSidePanel ? 'p-1.5 sm:p-2 md:p-3' : 'p-4'}
        >
            <div
                className={cn(
                    'bg-white rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden',
                    showJdSidePanel
                        ? 'max-h-[min(96dvh,calc(100dvh-0.75rem))] h-[min(96dvh,calc(100dvh-0.75rem))] max-w-[calc(100vw-0.75rem)] sm:max-w-[calc(100vw-1rem)] rounded-xl md:rounded-2xl'
                        : 'max-w-lg max-h-[90vh]',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                <div
                    className={cn(
                        showJdSidePanel
                            ? 'grid flex-1 min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)_auto]'
                            : 'flex flex-1 min-h-0 flex-col',
                    )}
                >
                    <div
                        className={cn(
                            'flex items-start justify-between gap-3 px-6 py-4 border-b border-gray-100 shrink-0',
                            showJdSidePanel && 'col-span-full row-start-1 lg:col-span-2',
                        )}
                    >
                        <div>
                            <h2 className="text-lg font-bold text-gray-900">{initialData ? 'Edit Job' : 'Post New Job'}</h2>
                            <p className="text-sm text-gray-400">{initialData ? 'Update the job posting details' : 'Create a new job posting for a client'}</p>
                        </div>
                        <div className="flex items-start gap-2">
                            <input
                                key={jdInputKey}
                                ref={jdInputRef}
                                type="file"
                                accept={JD_ACCEPT}
                                className="hidden"
                                onChange={(e) => void handleJdFileSelected(e.target.files?.[0] ?? null)}
                            />
                            <div className="min-w-0 rounded-xl border border-gray-200 bg-gray-50/80 p-2">
                                <button
                                    type="button"
                                    onClick={() => jdInputRef.current?.click()}
                                    disabled={jdParsing}
                                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                                >
                                    {jdParsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                                    Upload JD
                                </button>
                                <p className="mt-1 max-w-[150px] truncate text-[11px] text-gray-500" title={jdDisplayName || 'PDF, DOCX or TXT'}>
                                    {jdDisplayName || 'PDF, DOCX or TXT'}
                                </p>
                                {(canPreviewJd || clearSavedJd) && (
                                    <div className="mt-1 flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => void openJdPreview()}
                                            disabled={!canPreviewJd || jdPreviewLoading}
                                            className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                                        >
                                            {jdPreviewLoading ? (
                                                <Loader2 className="h-3 w-3 animate-spin" />
                                            ) : (
                                                <Eye className="h-3 w-3" />
                                            )}
                                            Preview
                                        </button>
                                        <button
                                            type="button"
                                            onClick={removeJdDocument}
                                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                                        >
                                            <Trash2 className="h-3 w-3" />
                                            Remove
                                        </button>
                                    </div>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setJdInputMode('paste');
                                        setErrors((p) => ({ ...p, jd_description: '' }));
                                    }}
                                    className="mt-1.5 w-full text-left text-[11px] font-semibold text-indigo-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
                                >
                                    Paste JD instead →
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    <form
                        id="post-new-job-form"
                        onSubmit={handleSubmit}
                        className={cn(
                            'px-6 py-5 space-y-4 overflow-y-auto min-h-0',
                            showJdSidePanel ? 'min-w-0 row-start-2 lg:col-start-1 lg:row-start-2' : 'flex-1',
                        )}
                    >
                        {errors.general && (
                            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">
                                {errors.general}
                            </div>
                        )}
                        {errors.jd_description && (
                            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">
                                {errors.jd_description}
                            </div>
                        )}
                        {jdParseMessage && !errors.jd_description && (
                            <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-lg text-sm text-indigo-700 space-y-2">
                                <p>{jdParseMessage}</p>
                                {jdAutofillSkippedCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={applyLatestJdSuggestions}
                                        className="text-xs font-bold uppercase tracking-wide text-indigo-800 underline decoration-purple-300 underline-offset-2 hover:text-indigo-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
                                    >
                                        Apply latest parser suggestions to all fields
                                    </button>
                                )}
                            </div>
                        )}

                        <div>
                            <label className={labelCls}>
                                Client <span className="text-red-500">*</span>
                            </label>
                            <p className="text-[11px] text-gray-500 mb-1.5">
                                Select the company and contact. Each option is a client contact linked to a company.
                            </p>
                            <div className="flex gap-2">
                                <select
                                    value={form.lead || ''}
                                    onChange={(e) => upd('lead', Number(e.target.value))}
                                    className={`flex-1 min-w-0 ${errors.lead ? inputErrCls : inputCls}`}
                                    disabled={leadsLoading}
                                >
                                    <option value="">{leadsLoading ? 'Loading clients...' : 'Select a client'}</option>
                                    {leads.map((l) => {
                                        const company = l.company_name || 'Unknown Company';
                                        const contact = `${l.first_name || ''} ${l.last_name || ''}`.trim() || 'No name';
                                        const display = `${company} — ${contact}`;
                                        return (
                                            <option key={l.id} value={l.id}>
                                                {display}
                                            </option>
                                        );
                                    })}
                                </select>
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        router.push('/clients?add=1&returnTo=jobs');
                                    }}
                                    className="shrink-0 px-3 py-2 text-xs font-semibold text-indigo-700 border border-indigo-200 rounded-lg bg-white hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 whitespace-nowrap"
                                >
                                    Add Client
                                </button>
                            </div>
                            {errors.lead && <p className="text-xs text-red-500 mt-0.5">{errors.lead}</p>}
                        </div>

                        <div>
                            <label className={labelCls}>
                                Job Owner <span className="text-red-500">*</span>
                            </label>
                            <select
                                value={form.owner_id || ''}
                                onChange={(e) => upd('owner_id', Number(e.target.value))}
                                className={`w-full ${errors.owner_id ? inputErrCls : inputCls}`}
                                disabled={ownersLoading || ownerOptions.length === 0}
                            >
                                <option value="">
                                    {ownersLoading ? 'Loading team members...' : 'Select job owner'}
                                </option>
                                {ownerOptions.map((owner) => (
                                    <option key={owner.id} value={owner.id}>
                                        {formatOwnerOptionLabel(owner)}
                                    </option>
                                ))}
                            </select>
                            {errors.owner_id && <p className="text-xs text-red-500 mt-0.5">{errors.owner_id}</p>}
                        </div>

                        <div>
                            <label className={labelCls}>Job Title (Client)</label>
                            <input
                                type="text"
                                value={form.client_job_designation || ''}
                                onChange={(e) => upd('client_job_designation', e.target.value)}
                                placeholder="e.g. Senior Software Engineer"
                                className={errors.client_job_designation ? inputErrCls : inputCls}
                            />
                            <p className="text-[11px] text-gray-500 mt-0.5">Exact title used by the client</p>
                            {errors.client_job_designation && (
                                <p className="text-xs text-red-500 mt-0.5">{errors.client_job_designation}</p>
                            )}
                        </div>

                        <div>
                            <label className={labelCls}>Industry designation</label>
                            <input
                                type="text"
                                value={form.industry_designation || ''}
                                onChange={(e) => upd('industry_designation', e.target.value)}
                                placeholder="e.g. Backend Developer"
                                className={errors.industry_designation ? inputErrCls : inputCls}
                            />
                            <p className="text-[11px] text-gray-500 mt-0.5">Simplified title for candidates</p>
                            {errors.industry_designation && (
                                <p className="text-xs text-red-500 mt-0.5">{errors.industry_designation}</p>
                            )}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                                <label className={labelCls}>Location</label>
                                <LocationSuggestInput
                                    value={form.job_location || ''}
                                    onChange={(next) => upd('job_location', next)}
                                    placeholder="e.g. Remote, Bangalore"
                                    className={errors.job_location ? inputErrCls : inputCls}
                                    error={errors.job_location}
                                />
                            </div>
                            <div>
                                <label className={labelCls}>Job Type</label>
                                <select
                                    value={coerceJobType(form.job_type)}
                                    onChange={(e) => upd('job_type', e.target.value)}
                                    className={errors.job_type ? inputErrCls : inputCls}
                                >
                                    {JOB_TYPE_OPTIONS.map((o) => (
                                        <option key={o.value} value={o.value}>
                                            {o.label}
                                        </option>
                                    ))}
                                </select>
                                {errors.job_type && <p className="text-xs text-red-500 mt-0.5">{errors.job_type}</p>}
                            </div>
                            <div>
                                <label className={labelCls}>Status</label>
                                <select
                                    value={coerceJobStatus(form.status)}
                                    onChange={(e) => upd('status', e.target.value)}
                                    className={errors.status ? inputErrCls : inputCls}
                                >
                                    {JOB_STATUS_OPTIONS.map((o) => (
                                        <option key={o.value} value={o.value}>
                                            {o.label}
                                        </option>
                                    ))}
                                </select>
                                {errors.status && <p className="text-xs text-red-500 mt-0.5">{errors.status}</p>}
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className={labelCls}>Salary Min</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.salary_min ?? ''}
                                    onChange={(e) => upd('salary_min', e.target.value ? Number(e.target.value) : undefined)}
                                    placeholder="e.g. 50000"
                                    className={errors.salary_min ? inputErrCls : inputCls}
                                />
                                {errors.salary_min && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.salary_min}</p>
                                )}
                            </div>
                            <div>
                                <label className={labelCls}>Salary Max</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.salary_max ?? ''}
                                    onChange={(e) => upd('salary_max', e.target.value ? Number(e.target.value) : undefined)}
                                    placeholder="e.g. 80000"
                                    className={errors.salary_max ? inputErrCls : inputCls}
                                />
                                {errors.salary_max && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.salary_max}</p>
                                )}
                            </div>
                            <div>
                                <label className={labelCls}>Currency</label>
                                <input
                                    type="text"
                                    value={form.salary_currency || ''}
                                    onChange={(e) => upd('salary_currency', e.target.value)}
                                    placeholder="e.g. INR, USD"
                                    className={errors.salary_currency ? inputErrCls : inputCls}
                                    maxLength={10}
                                />
                                {errors.salary_currency && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.salary_currency}</p>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={labelCls}>Experience Min (years)</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.experience_min ?? ''}
                                    onChange={(e) => upd('experience_min', e.target.value ? Number(e.target.value) : undefined)}
                                    placeholder="e.g. 2"
                                    className={errors.experience_min ? inputErrCls : inputCls}
                                />
                                {errors.experience_min && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.experience_min}</p>
                                )}
                            </div>
                            <div>
                                <label className={labelCls}>Experience Max (years)</label>
                                <input
                                    type="number"
                                    min={0}
                                    value={form.experience_max ?? ''}
                                    onChange={(e) => upd('experience_max', e.target.value ? Number(e.target.value) : undefined)}
                                    placeholder="e.g. 5"
                                    className={errors.experience_max ? inputErrCls : inputCls}
                                />
                                {errors.experience_max && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.experience_max}</p>
                                )}
                            </div>
                        </div>

                        <div className="space-y-3">
                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                                <PlainTextListInput
                                    label="Mandatory Skills"
                                    recommended
                                    value={form.mandatory_skills ?? []}
                                    placeholder={'e.g. Azure Data Factory\nSQL and T-SQL\nData modeling'}
                                    onChange={(next) => upd('mandatory_skills', next)}
                                />
                                <PlainTextListInput
                                    label="Optional / Good to Have Skills"
                                    value={form.optional_skills ?? []}
                                    placeholder={'e.g. Databricks\nPower BI'}
                                    onChange={(next) => upd('optional_skills', next)}
                                />
                            </div>
                            <DynamicListInput
                                label="Key Responsibilities"
                                value={form.key_responsibilities ?? []}
                                placeholder="Add responsibility"
                                onChange={(next) => upd('key_responsibilities', next)}
                            />
                        </div>

                        <div>
                            <JobReferLinksEditor
                                value={form.job_refer_links ?? []}
                                onChange={(next) => upd('job_refer_links', next)}
                                error={errors.job_refer_links ?? null}
                            />
                        </div>

                        <div>
                            <label className={labelCls}>Client Job ID</label>
                            <input
                                type="number"
                                min={0}
                                value={form.client_job_id ?? ''}
                                onChange={(e) => {
                                    const raw = e.target.value;
                                    if (raw === '') {
                                        upd('client_job_id', undefined);
                                        return;
                                    }
                                    const n = Number(raw);
                                    upd('client_job_id', Number.isFinite(n) ? n : undefined);
                                }}
                                placeholder="e.g. client ATS number"
                                className={errors.client_job_id ? inputErrCls : inputCls}
                            />
                            <p className="text-[11px] text-gray-500 mt-0.5">Optional. Auto-generated if left blank.</p>
                            {errors.client_job_id && (
                                <p className="text-xs text-red-500 mt-0.5">{errors.client_job_id}</p>
                            )}
                        </div>
                    </form>

                    {showJdSidePanel && (
                        <div
                            className="col-span-full row-start-3 flex min-h-[min(44vh,420px)] min-w-0 w-full flex-1 shrink-0 flex-col border-t border-slate-200 lg:col-span-1 lg:row-span-2 lg:row-start-2 lg:col-start-2 lg:min-h-0 lg:border-t-0 lg:border-l lg:border-slate-200"
                            role="region"
                            aria-label="Job description"
                        >
                            <div
                                className="flex shrink-0 gap-1 border-b border-white/10 bg-slate-950/55 p-2"
                                role="tablist"
                                aria-label="Job description input mode"
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={jdInputMode === 'upload'}
                                    onClick={() => setJdInputMode('upload')}
                                    className={cn(
                                        'flex-1 rounded-lg px-2 py-2 text-center text-xs font-semibold transition sm:px-3',
                                        jdInputMode === 'upload'
                                            ? 'bg-white text-slate-900 shadow-sm'
                                            : 'text-white/85 hover:bg-white/10',
                                    )}
                                >
                                    Upload JD
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={jdInputMode === 'paste'}
                                    onClick={() => {
                                        setJdInputMode('paste');
                                        setErrors((p) => ({ ...p, jd_description: '' }));
                                    }}
                                    className={cn(
                                        'flex-1 rounded-lg px-2 py-2 text-center text-xs font-semibold transition sm:px-3',
                                        jdInputMode === 'paste'
                                            ? 'bg-white text-slate-900 shadow-sm'
                                            : 'text-white/85 hover:bg-white/10',
                                    )}
                                >
                                    Paste JD
                                </button>
                            </div>
                            <div className="relative flex min-h-0 flex-1 flex-col bg-slate-900/90 p-1.5 sm:p-2 lg:rounded-br-2xl">
                                {jdInputMode === 'upload' ? (
                                    <>
                                        <div className="group absolute right-1.5 top-1.5 z-20 flex items-start justify-end p-2 sm:right-2 sm:top-2">
                                            <div
                                                className={cn(
                                                    'flex gap-0.5 rounded-lg border border-white/10 bg-black/45 p-0.5 shadow-sm backdrop-blur-sm',
                                                    'pointer-events-auto transition-opacity duration-200',
                                                    hasUploadPreview
                                                        ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100'
                                                        : 'opacity-0 pointer-events-none',
                                                )}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={openJdInNewTabFallback}
                                                    className="rounded-md p-2 text-white/95 transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                                                    title="Open in new tab"
                                                    aria-label="Open job description in new tab"
                                                >
                                                    <ExternalLink className="h-4 w-4" aria-hidden />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={dismissJdPreview}
                                                    className="rounded-md p-2 text-white/95 transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                                                    aria-label="Close preview"
                                                    title="Close preview"
                                                >
                                                    <X className="h-4 w-4" aria-hidden />
                                                </button>
                                            </div>
                                        </div>
                                        {jdPreviewLoading && (
                                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/60">
                                                <Loader2 className="h-9 w-9 animate-spin text-white" aria-hidden />
                                            </div>
                                        )}
                                        {jdPreviewUrl ? (
                                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-white shadow-md ring-1 ring-white/10">
                                                <iframe
                                                    src={pdfPreviewIframeSrc(jdPreviewUrl, jdFile, savedJdHref ?? undefined)}
                                                    title="Job description document preview"
                                                    className="h-full min-h-[min(52dvh,560px)] w-full flex-1 border-0 bg-white lg:min-h-0"
                                                    sandbox={jdPreviewSandboxed ? '' : undefined}
                                                />
                                            </div>
                                        ) : (
                                            !jdPreviewLoading && (
                                                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-white/70">
                                                    <p>Upload a JD using the control above, then click Preview to open it here.</p>
                                                </div>
                                            )
                                        )}
                                    </>
                                ) : (
                                    <>
                                        {pasteParsing && (
                                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/50">
                                                <Loader2 className="h-8 w-8 animate-spin text-white" aria-hidden />
                                            </div>
                                        )}
                                        <label className="sr-only" htmlFor="post-job-paste-jd">
                                            Paste job description
                                        </label>
                                        <textarea
                                            id="post-job-paste-jd"
                                            value={pastedJdText}
                                            onChange={(e) => {
                                                setPastedJdText(e.target.value);
                                                setErrors((p) => ({ ...p, jd_description: '' }));
                                            }}
                                            placeholder="Paste full JD here… We'll auto-fill the form after you pause typing (same parser as file upload)."
                                            spellCheck
                                            className="min-h-[min(52dvh,420px)] w-full flex-1 resize-y rounded-md border border-white/15 bg-white px-3 py-2.5 text-sm text-gray-900 shadow-inner placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 lg:min-h-0"
                                        />
                                        <p className="mt-1.5 px-0.5 text-[11px] leading-snug text-white/55">
                                            {pastedJdText.trim().length > 0 && pastedJdText.trim().length < JD_PASTE_PARSE_MIN_CHARS
                                                ? `Add at least ${JD_PASTE_PARSE_MIN_CHARS} characters to run the parser.`
                                                : 'Parsed fields merge into the form on the left. On save, pasted text is stored as a .txt attachment.'}
                                        </p>
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    <div
                        className={cn(
                            'flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-100 bg-white px-6 py-4',
                            showJdSidePanel &&
                            'min-w-0 col-span-full row-start-4 lg:col-span-1 lg:col-start-1 lg:row-start-3 lg:rounded-none lg:rounded-bl-2xl',
                        )}
                    >
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="post-new-job-form"
                            disabled={submitting}
                            className="px-5 py-2 text-sm font-bold text-white bg-[#4F46E5] hover:bg-[#4338CA] disabled:opacity-60 rounded-lg transition"
                        >
                            {submitting ? (initialData ? 'Saving...' : 'Creating...') : (initialData ? 'Save Changes' : 'Post Job')}
                        </button>
                    </div>
                </div>
            </div>
        </ModalBackdrop>
    );
}

export function JobsListPage({ config }: { config: JobsListPageConfig }) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { profile, loading: profileLoading } = useProfile();
    const JOBS_PAGE_SIZE = 25;
    /** Fewer companies per page = less JSON and faster first paint in grouped mode. */
    const JOBS_COMPANY_GROUP_PAGE_SIZE = 18;
    const [jobs, setJobs] = useState<Job[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [stats, setStats] = useState({ companies: 0, openPositions: 0, totalApplicants: 0, totalJobs: 0 });
    const [isLoading, setIsLoading] = useState(true);
    const [statsLoading, setStatsLoading] = useState(true);
    const [locationOptions, setLocationOptions] = useState<string[]>([]);
    const [error, setError] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchDebounced, setSearchDebounced] = useState('');
    const [page, setPage] = useState(1);
    const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
    const [expandedCompanies, setExpandedCompanies] = useState<Set<string>>(() => new Set());
    const [expandedJobTitles, setExpandedJobTitles] = useState<Set<string>>(() => new Set());
    const [statusFilter, setStatusFilter] = useState('all');
    const [deptFilter, setDeptFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');
    const [showAddModal, setShowAddModal] = useState(false);
    const [editingJob, setEditingJob] = useState<Job | null>(null);
    const [preselectedLeadId, setPreselectedLeadId] = useState<number | undefined>();
    const [detailModal, setDetailModal] = useState<'companies' | 'openPositions' | 'applicants' | 'jobs' | null>(null);
    const [searchFocused, setSearchFocused] = useState(false);
    const [inlineEditingCell, setInlineEditingCell] = useState<{ id: number; field: InlineJobField } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<InlineJobDraft | null>(null);
    const [inlineSavingKey, setInlineSavingKey] = useState<string | null>(null);
    const [bestMatchCounts, setBestMatchCounts] = useState<Record<number, number>>({});
    const [bestMatchCountsLoading, setBestMatchCountsLoading] = useState(false);
    const [bestMatchesModalJob, setBestMatchesModalJob] = useState<Job | null>(null);
    const [relatedOpeningsModal, setRelatedOpeningsModal] = useState<{
        anchor: Job;
        openings: Job[];
    } | null>(null);
    const [jobNotesModal, setJobNotesModal] = useState<{ jobId: number; jobTitle: string } | null>(null);
    const [jobReferLinksModal, setJobReferLinksModal] = useState<{
        jobId: number;
        jobTitle: string;
        links: string[];
    } | null>(null);
    const [companyGroups, setCompanyGroups] = useState<JobCompanyGroup[] | null>(null);
    const [tableGroupBy, setTableGroupBy] = useState<JobsTableGroupBy>('company');
    const [columnSort, setColumnSort] = useState<TableSortState>({
        key: JOBS_LIST_ACTIVITY_SORT_KEY,
        direction: 'desc',
    });
    const [showArchived, setShowArchived] = useState(false);
    const [showDeleted, setShowDeleted] = useState(false);
    const [archiveConfirm, setArchiveConfirm] = useState<JobsArchiveConfirmState | null>(null);
    const [archiveSubmitting, setArchiveSubmitting] = useState(false);
    const [deleteConfirm, setDeleteConfirm] = useState<{ jobId: number; title: string } | null>(null);
    const [deleteSubmitting, setDeleteSubmitting] = useState(false);
    const deleteInFlightRef = useRef(false);
    const [restoreDeletedConfirm, setRestoreDeletedConfirm] = useState<{ jobId: number; title: string } | null>(
        null,
    );
    const [restoreDeletedSubmitting, setRestoreDeletedSubmitting] = useState(false);
    const restoreDeletedInFlightRef = useRef(false);
    const jobsFetchAbortRef = useRef<AbortController | null>(null);
    const [companyContextReady, setCompanyContextReady] = useState(false);
    const { archiveJob, restoreJob, archiveJobs, restoreJobs } = useJobsArchiveActions();

    // Debounce search input; reset page when the committed search term changes
    useEffect(() => {
        const t = setTimeout(() => {
            setSearchDebounced((prev) => {
                if (prev !== searchQuery) {
                    setPage(1);
                }
                return searchQuery;
            });
        }, 300);
        return () => clearTimeout(t);
    }, [searchQuery]);

    /** API applies archive filters; `jobs` is already the visible set for the current mode. */
    const visibleJobs = jobs;
    const visibleJobIds = useMemo(() => visibleJobs.map((job) => job.id), [visibleJobs]);
    const { previewById: jobNotesPreviewById, isLoading: jobNotesPreviewLoading } = useBulkNotesPreview(
        'job_description',
        isLoading ? [] : visibleJobIds,
    );

    const listPageSize =
        tableGroupBy === 'company' && !showDeleted ? JOBS_COMPANY_GROUP_PAGE_SIZE : JOBS_PAGE_SIZE;

    /** Reopen Post New Job when returning from Clients with ?postJob=1&clientId= (leadId still accepted). */
    useEffect(() => {
        if (searchParams.get('postJob') !== '1') return;
        setShowAddModal(true);
        setEditingJob(null);
        const clientId = searchParams.get('clientId') ?? searchParams.get('leadId');
        if (clientId) {
            const parsed = Number(clientId);
            if (Number.isFinite(parsed) && parsed > 0) {
                setPreselectedLeadId(parsed);
            }
        } else {
            setPreselectedLeadId(undefined);
        }
        router.replace('/jobs', { scroll: false });
    }, [searchParams, router]);

    /** Start tenant-scoped job fetch as soon as a stored company id exists (do not wait for profile). */
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const stored = localStorage.getItem('company_id')?.trim();
        if (stored) {
            apiClient.defaults.headers.common['X-Company-Id'] = stored;
            setCompanyContextReady(true);
        }
    }, []);

    useEffect(() => {
        if (profileLoading) return;
        syncActiveCompanyId(profile?.companies);
        setCompanyContextReady(true);
    }, [profileLoading, profile?.companies]);

    const jobsListOrdering = useMemo(() => {
        if (columnSort?.key === JOBS_LIST_ACTIVITY_SORT_KEY) {
            return `${columnSort.direction === 'desc' ? '-' : ''}${JOBS_LIST_ACTIVITY_SORT_KEY}`;
        }
        return '-last_activity_at';
    }, [columnSort]);

    const toggleColumnSort = useCallback((key: string) => {
        setPage(1);
        setColumnSort((prev) => cycleTableSort(prev, key));
    }, []);

    const fetchJobs = useCallback(async () => {
        jobsFetchAbortRef.current?.abort();
        const controller = new AbortController();
        jobsFetchAbortRef.current = controller;
        setIsLoading(true);
        setError('');
        try {
            const useCompanyGroups = tableGroupBy === 'company' && !showDeleted;
            const listParams = {
                search: searchDebounced || undefined,
                page,
                size: useCompanyGroups ? JOBS_COMPANY_GROUP_PAGE_SIZE : JOBS_PAGE_SIZE,
                job_type: typeFilter && typeFilter !== 'all' ? typeFilter : undefined,
                job_location: deptFilter && deptFilter !== 'all' ? deptFilter : undefined,
                status: statusFilter && statusFilter !== 'all' ? statusFilter : undefined,
                archived_only: showArchived && !showDeleted ? true : undefined,
                deleted_only: showDeleted || undefined,
                ...(useCompanyGroups ? {} : { ordering: jobsListOrdering }),
            };
            const requestConfig = { signal: controller.signal };
            if (useCompanyGroups) {
                const res = await jobsService.getJobsGroupedByCompany(listParams, requestConfig);
                if (controller.signal.aborted) return;
                const groups = (res?.results ?? []).map((g) => ({
                    ...g,
                    jobs: sortJobsByActivityDesc(g.jobs ?? []),
                }));
                setCompanyGroups(groups);
                setJobs(groups.flatMap((g) => g.jobs));
                setTotalCount(res?.count ?? 0);
            } else {
                const res = await jobsService.getJobs(listParams, requestConfig);
                if (controller.signal.aborted) return;
                setCompanyGroups(null);
                setJobs(sortJobsByActivityDesc(res?.results ?? []));
                setTotalCount(res?.count ?? 0);
            }
        } catch (err) {
            if (controller.signal.aborted) return;
            setError(getApiError(err) || 'Failed to load jobs.');
            setJobs([]);
            setCompanyGroups(null);
            setTotalCount(0);
        } finally {
            if (!controller.signal.aborted) {
                setIsLoading(false);
            }
        }
    }, [
        searchDebounced,
        page,
        typeFilter,
        deptFilter,
        statusFilter,
        showArchived,
        showDeleted,
        JOBS_PAGE_SIZE,
        JOBS_COMPANY_GROUP_PAGE_SIZE,
        jobsListOrdering,
        tableGroupBy,
    ]);

    const fetchJobStatsFast = useCallback(async () => {
        setStatsLoading(true);
        try {
            const s = await jobsService.getStats({ includeApplicants: false });
            setStats((prev) => ({
                companies: s?.companies ?? prev.companies,
                openPositions: s?.open_positions ?? prev.openPositions,
                totalJobs: s?.total_jobs ?? prev.totalJobs,
                totalApplicants: prev.totalApplicants,
            }));
        } catch {
            /* keep prior stats */
        } finally {
            setStatsLoading(false);
        }
    }, []);

    const fetchApplicantStat = useCallback(async () => {
        try {
            const s = await jobsService.getStats({ includeApplicants: true });
            setStats((prev) => ({
                ...prev,
                companies: s?.companies ?? prev.companies,
                openPositions: s?.open_positions ?? prev.openPositions,
                totalJobs: s?.total_jobs ?? prev.totalJobs,
                totalApplicants: s?.total_applicants ?? prev.totalApplicants,
            }));
        } catch {
            /* keep prior stats */
        }
    }, []);

    const refreshDashboardStats = useCallback(async () => {
        await fetchJobStatsFast();
        await fetchApplicantStat();
    }, [fetchJobStatsFast, fetchApplicantStat]);

    const fetchLocationOptions = useCallback(async () => {
        try {
            const res = await jobsService.getLocationOptions({
                search: searchDebounced || undefined,
                job_type: typeFilter && typeFilter !== 'all' ? typeFilter : undefined,
                status: statusFilter && statusFilter !== 'all' ? statusFilter : undefined,
                archived_only: showArchived && !showDeleted ? true : undefined,
                deleted_only: showDeleted || undefined,
            });
            setLocationOptions(res?.locations ?? []);
        } catch {
            setLocationOptions([]);
        }
    }, [searchDebounced, typeFilter, statusFilter, showArchived, showDeleted]);

    useEffect(() => {
        if (!companyContextReady) return;
        fetchJobs();
    }, [fetchJobs, companyContextReady]);

    useEffect(() => {
        if (!companyContextReady) return;
        void fetchJobStatsFast();
    }, [fetchJobStatsFast, companyContextReady]);

    useEffect(() => {
        if (!companyContextReady || isLoading) return;
        void fetchApplicantStat();
        fetchLocationOptions();
    }, [companyContextReady, isLoading, fetchApplicantStat, fetchLocationOptions]);

    const locationSelectOptions = useMemo(() => {
        if (deptFilter === 'all' || locationOptions.includes(deptFilter)) return locationOptions;
        return [...locationOptions, deptFilter].sort((a, b) => a.localeCompare(b));
    }, [locationOptions, deptFilter]);

    /** Load match badges after the table is visible (avoids blocking initial render). */
    useEffect(() => {
        if (!config.showShortlisted) {
            setBestMatchCounts({});
            return;
        }
        if (!visibleJobs.length || isLoading) {
            setBestMatchCounts({});
            return;
        }
        const ids = [...new Set(visibleJobs.map((j) => j.id))];
        let cancelled = false;
        const timer = window.setTimeout(() => {
            setBestMatchCountsLoading(true);
            void (async () => {
                try {
                    await new Promise<void>((resolve) => {
                        if (typeof window.requestIdleCallback === 'function') {
                            window.requestIdleCallback(() => resolve(), { timeout: 800 });
                        } else {
                            window.setTimeout(resolve, 150);
                        }
                    });
                    if (cancelled) return;
                    const { counts } = await jobsService.bestMatchCounts(ids);
                    if (cancelled) return;
                    const next: Record<number, number> = {};
                    for (const [key, raw] of Object.entries(counts)) {
                        next[Number(key)] = typeof raw === 'number' ? raw : 0;
                    }
                    setBestMatchCounts(next);
                } catch {
                    if (!cancelled) setBestMatchCounts({});
                } finally {
                    if (!cancelled) setBestMatchCountsLoading(false);
                }
            })();
        }, 0);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [config.showShortlisted, visibleJobs, isLoading]);

    /** QnA / shortlist changes may change counts, job order, and Updated timestamps. */
    const handleScreeningPipelineChanged = useCallback(() => {
        void fetchJobs();
        if (!jobs.length) return;
        const ids = [...new Set(jobs.map((j) => j.id))];
        setBestMatchCountsLoading(true);
        void jobsService
            .bestMatchCounts(ids)
            .then(({ counts }) => {
                const next: Record<number, number> = {};
                for (const [key, raw] of Object.entries(counts)) {
                    next[Number(key)] = typeof raw === 'number' ? raw : 0;
                }
                setBestMatchCounts(next);
            })
            .catch(() => setBestMatchCounts({}))
            .finally(() => setBestMatchCountsLoading(false));
    }, [fetchJobs, jobs]);

    const handleShortListCountClick = useCallback(
        (job: Job) => {
            const related = getRelatedJobOpenings(job, visibleJobs);
            if (related.length <= 1) {
                setBestMatchesModalJob(job);
                return;
            }
            setRelatedOpeningsModal({ anchor: job, openings: related });
        },
        [visibleJobs],
    );

    const openBestMatchesFromRelated = useCallback((job: Job) => {
        setRelatedOpeningsModal(null);
        setBestMatchesModalJob(job);
    }, []);

    const toggleCompany = (company: string) => {
        setExpandedCompanies((prev) => {
            const next = new Set(prev);
            if (next.has(company)) {
                next.delete(company);
                const prefix = `${company}\u001f`;
                setExpandedJobTitles((titles) => {
                    const tnext = new Set<string>();
                    for (const k of titles) {
                        if (!k.startsWith(prefix)) tnext.add(k);
                    }
                    return tnext;
                });
            } else {
                next.add(company);
            }
            return next;
        });
    };

    const toggleJobTitleGroup = (company: string, title: string) => {
        const key = jobTitleCompositeKey(company, title);
        setExpandedJobTitles((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    const toggleRow = (id: number) => {
        setExpandedRows((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const pageStats = useMemo(() => {
        const companyKeys = new Set(visibleJobs.map((job) => jobCompanyKey(job)));
        return {
            companies: companyKeys.size,
            openPositions: visibleJobs.length,
            totalJobs: visibleJobs.length,
            totalApplicants: stats.totalApplicants,
        };
    }, [visibleJobs, stats.totalApplicants]);

    const groupedByCompany = useMemo(
        () =>
            visibleJobs.reduce<Record<string, Job[]>>((acc, job) => {
                const key = jobCompanyKey(job);
                if (!acc[key]) acc[key] = [];
                acc[key].push(job);
                return acc;
            }, {}),
        [visibleJobs],
    );

    const groupedByCompanyAndTitle = useMemo(() => {
        const out: Record<string, Record<string, Job[]>> = {};
        for (const job of visibleJobs) {
            const company = jobCompanyKey(job);
            const title = jobTitleGroupKey(job);
            if (!out[company]) out[company] = {};
            if (!out[company][title]) out[company][title] = [];
            out[company][title].push(job);
        }
        return out;
    }, [visibleJobs]);

    const groupedByJobTitle = useMemo(
        () =>
            visibleJobs.reduce<Record<string, Job[]>>((acc, job) => {
                const key = jobTitleGroupKey(job);
                if (!acc[key]) acc[key] = [];
                acc[key].push(job);
                return acc;
            }, {}),
        [visibleJobs],
    );

    const tableGroupEntries = useMemo(() => {
        const companyEntries: [string, Job[]][] =
            tableGroupBy === 'company' && companyGroups?.length
                ? companyGroups.map((g) => [g.company_name, g.jobs ?? []])
                : Object.entries(groupedByCompany);
        const titleEntries = Object.entries(groupedByJobTitle);

        if (isDefaultJobsActivitySort(columnSort)) {
            if (tableGroupBy === 'company' && companyGroups?.length) {
                return companyEntries;
            }
            return sortJobGroupEntries(
                tableGroupBy === 'company' ? companyEntries : titleEntries,
                'desc',
            );
        }
        if (columnSort?.key === JOBS_LIST_UPDATED_SORT_KEY || columnSort?.key === JOBS_LIST_ACTIVITY_SORT_KEY) {
            const entries = tableGroupBy === 'company' ? companyEntries : titleEntries;
            return sortJobGroupEntries(entries, columnSort.direction);
        }
        if (tableGroupBy === 'company') {
            return sortJobGroupEntries(companyEntries);
        }
        return sortJobGroupEntries(titleEntries);
    }, [tableGroupBy, groupedByCompany, groupedByJobTitle, columnSort, companyGroups]);

    const compareExpandedJobs = useMemo(() => {
        if (columnSort?.key === JOBS_LIST_ACTIVITY_SORT_KEY || columnSort?.key === JOBS_LIST_UPDATED_SORT_KEY) {
            const direction = columnSort.direction;
            return (a: Job, b: Job) => compareJobsByActivityAt(a, b, direction);
        }
        return compareJobsByActivityAtDesc;
    }, [columnSort]);

    useEffect(() => {
        setExpandedRows(new Set());
        setExpandedCompanies(new Set());
        setExpandedJobTitles(new Set());
    }, [tableGroupBy]);

    const searchSuggestions = (() => {
        const q = (searchQuery || '').trim().toLowerCase();
        if (!q || q.length < 2) return [];
        const seen = new Set<string>();
        const out: string[] = [];
        for (const job of visibleJobs) {
            const company = job.lead?.company_name?.trim();
            if (company && !seen.has(company) && company.toLowerCase().includes(q)) {
                seen.add(company);
                out.push(company);
            }
            const title = job.client_job_designation ?? job.industry_designation;
            if (title && !seen.has(title) && title.toLowerCase().includes(q)) {
                seen.add(title);
                out.push(title);
            }
            const loc = job.job_location?.trim();
            if (loc && !seen.has(loc) && loc.toLowerCase().includes(q)) {
                seen.add(loc);
                out.push(loc);
            }
        }
        return out.slice(0, 8);
    })();

    const expandAll = () => {
        if (tableGroupBy === 'company') {
            const companies = Object.keys(groupedByCompanyAndTitle);
            setExpandedCompanies(new Set(companies));
            const titleKeys = new Set<string>();
            for (const c of companies) {
                for (const t of Object.keys(groupedByCompanyAndTitle[c] ?? {})) {
                    titleKeys.add(jobTitleCompositeKey(c, t));
                }
            }
            setExpandedJobTitles(titleKeys);
        } else {
            const ids = Object.values(groupedByJobTitle).map((groupJobs) => groupJobs[0].id);
            setExpandedRows(new Set(ids));
        }
    };

    const handleStatClick = (key: 'companies' | 'openPositions' | 'applicants' | 'jobs') => {
        if (key === 'applicants') {
            router.push('/candidates');
            return;
        }
        if (key === 'jobs') {
            expandAll();
        }
        setDetailModal(key);
    };

    const statCards: { key: 'companies' | 'openPositions' | 'applicants' | 'jobs'; label: string; value: number; icon: typeof Building2; color: string; bg: string }[] = [
        { key: 'companies', label: 'Companies', value: pageStats.companies, icon: Building2, color: 'text-blue-600', bg: 'bg-blue-50' },
        { key: 'openPositions', label: 'Open Positions', value: pageStats.openPositions, icon: Briefcase, color: 'text-green-600', bg: 'bg-green-50' },
        { key: 'applicants', label: 'Total Applicants', value: pageStats.totalApplicants, icon: Users, color: 'text-[var(--accent)]', bg: 'bg-[var(--accent-soft)]' },
        { key: 'jobs', label: 'Total Jobs', value: pageStats.totalJobs, icon: Calendar, color: 'text-amber-600', bg: 'bg-amber-50' },
    ];

    const handleArchiveConfirm = async () => {
        if (!archiveConfirm || archiveSubmitting) return;
        setArchiveSubmitting(true);
        setError('');
        try {
            switch (archiveConfirm.kind) {
                case 'archive-company':
                    await archiveJobs(archiveConfirm.jobIds);
                    break;
                case 'restore-company':
                    await restoreJobs(archiveConfirm.jobIds);
                    break;
                case 'archive-job':
                    await archiveJob(archiveConfirm.jobId);
                    break;
                case 'restore-job':
                    await restoreJob(archiveConfirm.jobId);
                    break;
                case 'archive-title-group':
                    await archiveJobs(archiveConfirm.jobIds);
                    break;
                case 'restore-title-group':
                    await restoreJobs(archiveConfirm.jobIds);
                    break;
            }
            setArchiveConfirm(null);
            await fetchJobs();
            await refreshDashboardStats();
        } catch (err) {
            setError(getApiError(err) || 'Archive action failed.');
        } finally {
            setArchiveSubmitting(false);
        }
    };

    const handleDeleteConfirm = async () => {
        if (!deleteConfirm || deleteSubmitting || deleteInFlightRef.current) return;
        deleteInFlightRef.current = true;
        setDeleteSubmitting(true);
        const jobId = deleteConfirm.jobId;
        try {
            await jobsService.deleteJob(jobId);
            setDeleteConfirm(null);
            toast.success('Job deleted.');
            await fetchJobs();
            await refreshDashboardStats();
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to delete job.');
        } finally {
            deleteInFlightRef.current = false;
            setDeleteSubmitting(false);
        }
    };

    const handleRestoreDeletedConfirm = async () => {
        if (!restoreDeletedConfirm || restoreDeletedSubmitting || restoreDeletedInFlightRef.current) return;
        restoreDeletedInFlightRef.current = true;
        setRestoreDeletedSubmitting(true);
        try {
            await jobsService.restoreDeletedJob(restoreDeletedConfirm.jobId);
            setRestoreDeletedConfirm(null);
            toast.success('Job restored.');
            await fetchJobs();
            await refreshDashboardStats();
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to restore job.');
        } finally {
            restoreDeletedInFlightRef.current = false;
            setRestoreDeletedSubmitting(false);
        }
    };

    const archiveConfirmCopy = (() => {
        if (!archiveConfirm) return null;
        switch (archiveConfirm.kind) {
            case 'archive-company':
                return {
                    title: 'Archive company',
                    message: 'Archive this company and all associated jobs?',
                    confirmLabel: 'Archive',
                    confirmVariant: 'amber' as const,
                };
            case 'restore-company':
                return {
                    title: 'Restore company',
                    message: 'Restore this company and all associated jobs to the active list?',
                    confirmLabel: 'Restore',
                    confirmVariant: 'default' as const,
                };
            case 'archive-job':
                return {
                    title: 'Archive job',
                    message: 'Archive this job?',
                    confirmLabel: 'Archive',
                    confirmVariant: 'amber' as const,
                };
            case 'restore-job':
                return {
                    title: 'Restore job',
                    message: 'Restore this job to the active list?',
                    confirmLabel: 'Restore',
                    confirmVariant: 'default' as const,
                };
            case 'archive-title-group':
                return {
                    title: 'Archive job group',
                    message: 'Archive all openings in this job title group?',
                    confirmLabel: 'Archive',
                    confirmVariant: 'amber' as const,
                };
            case 'restore-title-group':
                return {
                    title: 'Restore job group',
                    message: 'Restore all openings in this job title group?',
                    confirmLabel: 'Restore',
                    confirmVariant: 'default' as const,
                };
        }
    })();

    const openJobEditor = (job: Job) => {
        setInlineEditingCell(null);
        setInlineDraft(null);
        setEditingJob(job);
        setShowAddModal(true);
    };

    const startInlineEdit = (job: Job, field: InlineJobField) => {
        setInlineEditingCell({ id: job.id, field });
        setInlineDraft(buildInlineJobDraft(job));
    };

    const cancelInlineEdit = () => {
        setInlineEditingCell(null);
        setInlineDraft(null);
    };

    const updateInlineDraft = (key: InlineJobField, value: string) => {
        setInlineDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    };

    const isEditingCell = (job: Job, field: InlineJobField) =>
        inlineEditingCell?.id === job.id && inlineEditingCell.field === field;

    const isSavingCell = (job: Job, field: InlineJobField) =>
        inlineSavingKey === `${job.id}:${field}`;

    const saveInlineEdit = async (job: Job) => {
        if (!inlineEditingCell || !inlineDraft) return;
        const field = inlineEditingCell.field;
        const key = `${job.id}:${field}`;
        setInlineSavingKey(key);
        try {
            const payload: Partial<CreateJobPayload> = {};
            if (field === 'client_job_designation') payload.client_job_designation = inlineDraft.client_job_designation.trim();
            if (field === 'job_location') payload.job_location = inlineDraft.job_location.trim();
            if (field === 'job_type') payload.job_type = inlineDraft.job_type;
            if (field === 'status') payload.status = inlineDraft.status;
            const updated = await jobsService.updateJob(job.id, payload);
            setJobs((prev) => sortJobsByActivityDesc(prev.map((item) => (item.id === updated.id ? updated : item))));
            void fetchJobs();
            cancelInlineEdit();
        } catch (err) {
            alert(getApiError(err) || 'Failed to update job.');
        } finally {
            setInlineSavingKey(null);
        }
    };

    const renderInlineControls = (job: Job, field: InlineJobField) => {
        const saving = isSavingCell(job, field);
        return (
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        void saveInlineEdit(job);
                    }}
                    disabled={saving}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent)] text-[var(--text-inverse)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                    title="Save"
                >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                </button>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        cancelInlineEdit();
                    }}
                    disabled={saving}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60"
                    title="Cancel"
                >
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    };

    const inlineInputCls = 'h-8 w-full min-w-0 max-w-full rounded-lg border border-indigo-200 bg-white px-2.5 text-[12px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-400';

    const renderArchiveButton = (
        onClick: () => void,
        {
            mode,
            label,
        }: {
            mode: 'archive' | 'restore';
            label: string;
        },
    ) => (
        <button
            type="button"
            onClick={onClick}
            title={label}
            aria-label={label}
            className={cn(
                ACTION_BTN,
                mode === 'archive'
                    ? 'text-amber-700 hover:bg-amber-50'
                    : 'text-emerald-700 hover:bg-emerald-50',
            )}
        >
            {mode === 'archive' ? (
                <Archive className="h-3.5 w-3.5" aria-hidden />
            ) : (
                <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
            )}
        </button>
    );

    const renderRestoreDeletedButton = (job: Job) => (
        <button
            type="button"
            onClick={() =>
                setRestoreDeletedConfirm({
                    jobId: job.id,
                    title: job.client_job_designation ?? job.industry_designation ?? 'this job',
                })
            }
            title="Restore Job"
            aria-label="Restore deleted job"
            className={cn(ACTION_BTN, 'text-green-600 hover:bg-green-50')}
        >
            <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
        </button>
    );

    const renderDeleteButton = (job: Job) => (
        <button
            type="button"
            onClick={() =>
                setDeleteConfirm({
                    jobId: job.id,
                    title: job.client_job_designation ?? job.industry_designation ?? 'this job',
                })
            }
            title="Delete Job"
            aria-label="Delete job"
            className={cn(ACTION_BTN, 'text-red-600 hover:bg-red-50')}
        >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </button>
    );

    const renderShortListViewEditButtons = (job: Job, { includeEdit = true }: { includeEdit?: boolean } = {}) => (
        <>
            {config.showShortlisted ? (
                // TODO(Job Benchpool): Implement shortlisted logic once backend APIs are available.
                <button
                    type="button"
                    onClick={() => setBestMatchesModalJob(job)}
                    title="Short Listed"
                    aria-label="Open short listed"
                    className={cn(ACTION_BTN, 'text-[var(--accent)] hover:bg-[var(--accent-soft)]')}
                >
                    <Users className="h-3.5 w-3.5" aria-hidden />
                </button>
            ) : null}
            <button
                type="button"
                onClick={() => router.push(`/jobs/${job.id}`)}
                title="View"
                aria-label="View job"
                className={cn(ACTION_BTN, 'text-gray-500 hover:bg-gray-100 hover:text-gray-800')}
            >
                <Eye className="h-3.5 w-3.5" aria-hidden />
            </button>
            {includeEdit ? (
                <button
                    type="button"
                    onClick={() => openJobEditor(job)}
                    title="Edit"
                    aria-label="Edit job"
                    className={cn(ACTION_BTN, 'text-gray-500 hover:bg-gray-100 hover:text-gray-800')}
                >
                    <FileEdit className="h-3.5 w-3.5" aria-hidden />
                </button>
            ) : null}
        </>
    );

    const renderCompanyActionCell = (
        companyKey: string,
        companyJobs: Job[],
        bgClassName: string,
    ) => {
        const jobIds = companyJobs.map((j) => j.id);
        const companyArchived = areAllJobsArchived(companyJobs);

        return (
            <td
                className={cn(ACTION_CELL_BASE, 'min-w-[72px]', bgClassName)}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="inline-flex items-center justify-end gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
                    {showArchived && companyArchived ? (
                        renderArchiveButton(
                            () =>
                                setArchiveConfirm({
                                    kind: 'restore-company',
                                    companyKey,
                                    jobIds,
                                }),
                            { mode: 'restore', label: 'Restore Company' },
                        )
                    ) : (
                        !showArchived
                            ? renderArchiveButton(
                                () =>
                                    setArchiveConfirm({
                                        kind: 'archive-company',
                                        companyKey,
                                        jobIds,
                                    }),
                                {
                                    mode: 'archive',
                                    label: 'Archive Company & All Jobs',
                                },
                            )
                            : null
                    )}
                </div>
            </td>
        );
    };

    const renderTitleGroupActionCell = (groupJobs: Job[], representativeJob: Job, bgClassName: string) => {
        const jobIds = groupJobs.map((j) => j.id);
        const allArchived = areAllJobsArchived(groupJobs);

        return (
            <td
                className={cn(ACTION_CELL_BASE, 'min-w-[148px]', bgClassName)}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="inline-flex items-center justify-end gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
                    {showArchived && allArchived ? (
                        <>
                            <button
                                type="button"
                                onClick={() => router.push(`/jobs/${representativeJob.id}`)}
                                title="View"
                                aria-label="View job"
                                className={cn(ACTION_BTN, 'text-gray-500 hover:bg-gray-100 hover:text-gray-800')}
                            >
                                <Eye className="h-3.5 w-3.5" aria-hidden />
                            </button>
                            {renderArchiveButton(
                                () =>
                                    setArchiveConfirm({
                                        kind: 'restore-title-group',
                                        jobIds,
                                    }),
                                { mode: 'restore', label: 'Restore Job Group' },
                            )}
                        </>
                    ) : (
                        <>
                            {renderShortListViewEditButtons(representativeJob)}
                            {!showArchived
                                ? renderArchiveButton(
                                    () =>
                                        setArchiveConfirm({
                                            kind: 'archive-title-group',
                                            jobIds,
                                        }),
                                    { mode: 'archive', label: 'Archive Job Group' },
                                )
                                : null}
                        </>
                    )}
                </div>
            </td>
        );
    };

    const renderJobActionCell = (
        job: Job,
        bgClassName = 'bg-white group-hover:bg-gray-50/50',
        options?: { includeArchive?: boolean },
    ) => {
        const jobArchived = isJobArchived(job);
        const includeArchive = options?.includeArchive ?? false;

        if (showDeleted) {
            return (
                <td
                    className={cn(ACTION_CELL_BASE, 'min-w-[72px]', bgClassName)}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="inline-flex items-center justify-end gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
                        <button
                            type="button"
                            onClick={() => router.push(`/jobs/${job.id}`)}
                            title="View"
                            aria-label="View job"
                            className={cn(ACTION_BTN, 'text-gray-500 hover:bg-gray-100 hover:text-gray-800')}
                        >
                            <Eye className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        {renderRestoreDeletedButton(job)}
                    </div>
                </td>
            );
        }

        if (showArchived && jobArchived) {
            return (
                <td
                    className={cn(ACTION_CELL_BASE, 'min-w-[72px]', bgClassName)}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="inline-flex items-center justify-end gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
                        <button
                            type="button"
                            onClick={() => router.push(`/jobs/${job.id}`)}
                            title="View"
                            aria-label="View job"
                            className={cn(ACTION_BTN, 'text-gray-500 hover:bg-gray-100 hover:text-gray-800')}
                        >
                            <Eye className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        {renderArchiveButton(
                            () => setArchiveConfirm({ kind: 'restore-job', jobId: job.id }),
                            { mode: 'restore', label: 'Restore Job' },
                        )}
                    </div>
                </td>
            );
        }

        return (
            <td
                className={cn(ACTION_CELL_BASE, includeArchive ? 'min-w-[176px]' : 'min-w-[136px]', bgClassName)}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="inline-flex items-center justify-end gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5 shadow-sm">
                    {renderShortListViewEditButtons(job)}
                    {includeArchive && !showArchived
                        ? renderArchiveButton(
                            () => setArchiveConfirm({ kind: 'archive-job', jobId: job.id }),
                            { mode: 'archive', label: 'Archive Job' },
                        )
                        : null}
                    {!showArchived && !showDeleted ? renderDeleteButton(job) : null}
                </div>
            </td>
        );
    };

    const renderShortListCountCell = (job: Job, className = 'px-4 py-2') => (
        <td className={className}>
            {bestMatchCountsLoading ? (
                <Loader2
                    className="h-4 w-4 animate-spin text-indigo-600"
                    aria-label="Loading short listed count"
                />
            ) : (
                <button
                    type="button"
                    onClick={() => handleShortListCountClick(job)}
                    className="rounded-md px-1.5 py-0.5 text-base font-bold tabular-nums text-indigo-700 hover:bg-indigo-50 hover:underline focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    title="View related openings and short listed candidates"
                >
                    {bestMatchCounts[job.id] ?? 0}
                </button>
            )}
        </td>
    );

    const tableColSpan = config.showShortlisted ? 16 : 15;

    const renderJobDataRow = (job: Job, titleCellClassName: string, showCompanyNameInTitleColumn: boolean) => (
        <tr key={job.id} className="group border-b border-gray-100 bg-gray-50/30 hover:bg-gray-50/50">
            <td className="px-4 py-2" />
            {config.showShortlisted ? renderShortListCountCell(job) : null}
            <td
                className={titleCellClassName}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'client_job_designation');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'client_job_designation') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                            type="text"
                            value={inlineDraft.client_job_designation}
                            onChange={(e) => updateInlineDraft('client_job_designation', e.target.value)}
                            className={inlineInputCls}
                            placeholder="Job title"
                        />
                        {renderInlineControls(job, 'client_job_designation')}
                    </div>
                ) : showCompanyNameInTitleColumn ? (
                    <div className="space-y-0.5">
                        <span className="text-sm font-medium text-gray-900 block">{job.lead?.company_name ?? '—'}</span>
                        <span className="text-xs text-gray-500 block">
                            {job.client_job_designation ?? job.industry_designation ?? '—'}
                        </span>
                    </div>
                ) : (
                    <span className="text-sm text-gray-700">
                        {job.client_job_designation ?? job.industry_designation ?? '—'}
                    </span>
                )}
            </td>
            <td
                className="px-4 py-2 text-sm text-gray-500 whitespace-nowrap"
                title={formatJobUpdatedAt(jobListActivityDisplayAt(job))}
            >
                {formatJobUpdatedAt(jobListActivityDisplayAt(job))}
            </td>
            <td className="px-4 py-2 text-sm text-gray-500">
                <JobNotesCell
                    jobId={job.id}
                    jobTitle={job.client_job_designation ?? job.industry_designation ?? 'Job'}
                    preview={jobNotesPreviewById.get(String(job.id)) ?? ''}
                    isLoading={jobNotesPreviewLoading}
                    onOpenNotes={() =>
                        setJobNotesModal({
                            jobId: job.id,
                            jobTitle:
                                job.client_job_designation ?? job.industry_designation ?? 'Job',
                        })
                    }
                />
            </td>
            <td className="px-4 py-2 text-center text-sm text-gray-500" onClick={(e) => e.stopPropagation()}>
                <DocumentOpenButton
                    href={
                        job.has_jd_file || job.jd_description
                            ? API_ROUTES.jobs.jdFile(job.id)
                            : null
                    }
                    savedHref={job.jd_description}
                    previewFetchHref={
                        job.has_jd_file || job.jd_description ? API_ROUTES.jobs.jdFile(job.id) : null
                    }
                    prepareDownloadInPreviewTab
                    title="Open job description"
                    resourceName="job description"
                    unavailableTitle="Job description unavailable"
                    onUnavailable={(message) => toast.error(message)}
                >
                    <FileText className="h-4 w-4" aria-hidden />
                </DocumentOpenButton>
            </td>
            <td className="px-4 py-2 text-sm text-gray-500">
                <JobReferLinksCell
                    links={job.job_refer_links}
                    onManage={() =>
                        setJobReferLinksModal({
                            jobId: job.id,
                            jobTitle:
                                job.client_job_designation ?? job.industry_designation ?? 'Job',
                            links: job.job_refer_links ?? [],
                        })
                    }
                />
            </td>
            <td
                className="px-4 py-2 text-sm text-gray-500"
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'job_location');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'job_location') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <LocationSuggestInput
                            value={inlineDraft.job_location}
                            onChange={(next) => updateInlineDraft('job_location', next)}
                            placeholder="Location"
                            className={inlineInputCls}
                        />
                        {renderInlineControls(job, 'job_location')}
                    </div>
                ) : (
                    job.job_location ?? '—'
                )}
            </td>
            <td className="px-4 py-2 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                {formatSalaryAmount(job.salary_min, job.salary_currency)}
            </td>
            <td className="px-4 py-2 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                {formatSalaryAmount(job.salary_max, job.salary_currency)}
            </td>
            <td className="px-4 py-2 text-sm whitespace-nowrap text-gray-700 tabular-nums">
                {formatJobExperienceYears(job)}
            </td>
            <td
                className="px-4 py-2 text-sm text-gray-500"
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'job_type');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'job_type') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <select
                            value={inlineDraft.job_type}
                            onChange={(e) => updateInlineDraft('job_type', e.target.value)}
                            className={inlineInputCls}
                        >
                            {JOB_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                        {renderInlineControls(job, 'job_type')}
                    </div>
                ) : (
                    formatJobType(job.job_type)
                )}
            </td>
            <td
                className="px-4 py-2 text-sm text-gray-500"
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    startInlineEdit(job, 'status');
                }}
                title="Double-click to edit"
            >
                {isEditingCell(job, 'status') && inlineDraft ? (
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <StatusDropdown
                            variant="plain"
                            className="min-w-0 w-full"
                            triggerClassName={inlineInputCls}
                            value={inlineDraft.status}
                            options={JOB_STATUS_OPTIONS}
                            onChange={(next) => updateInlineDraft('status', next)}
                            ariaLabel="Job status"
                        />
                        {renderInlineControls(job, 'status')}
                    </div>
                ) : (
                    formatJobStatus(job.status)
                )}
            </td>
            <td className="px-4 py-2 text-sm text-gray-500">{formatJobOwner(job)}</td>
            <td className="px-4 py-2">
                <Button variant="secondary" size="sm" onClick={() => router.push(`/jobs/${job.id}`)}>
                    View
                </Button>
            </td>
            {renderJobActionCell(job, 'bg-gray-50/30 group-hover:bg-gray-50/50', { includeArchive: true })}
        </tr>
    );

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-xl font-semibold text-[var(--text-strong)] tracking-tight">
                        {config.pageTitle}
                    </h1>
                    <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)]">
                        {config.pageSubtitle}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => setShowAddModal(true)}
                    className="inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-[var(--radius-sm)] bg-[var(--accent)] text-[var(--text-inverse)] font-semibold text-xs shadow-2xs hover:bg-[var(--accent-hover)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:ring-offset-2 shrink-0 self-end sm:self-auto"
                >
                    <Plus className="h-4 w-4" />
                    Post New Job
                </button>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map(({ key, label, value, icon: Icon, color, bg }) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => handleStatClick(key)}
                        className="bg-[var(--surface)] rounded-[var(--radius-md)] border border-[var(--border)] p-3.5 sm:p-4 flex items-center gap-3.5 shadow-2xs text-left hover:border-[var(--accent)] hover:shadow-sm transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:ring-offset-2"
                    >
                        <div className={`p-2.5 rounded-lg ${bg}`}>
                            <Icon className={`h-5 w-5 ${color}`} aria-hidden="true" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-gray-900">
                                {statsLoading ? '—' : value}
                            </p>
                            <p className="text-sm text-gray-500">{label}</p>
                        </div>
                    </button>
                ))}
            </div>

            {/* Actions + Search */}
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:gap-3">
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <div
                            className="inline-flex h-10 shrink-0 items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5"
                            role="group"
                            aria-label="Group jobs table by"
                        >
                            <button
                                type="button"
                                onClick={() => setTableGroupBy('company')}
                                className={cn(
                                    'inline-flex h-full items-center rounded-md px-3 text-xs font-semibold transition-colors',
                                    tableGroupBy === 'company'
                                        ? 'bg-[var(--surface)] text-[var(--accent-strong)] shadow-2xs'
                                        : 'text-gray-600 hover:text-gray-900',
                                )}
                            >
                                By company
                            </button>
                            <button
                                type="button"
                                onClick={() => setTableGroupBy('job_title')}
                                className={cn(
                                    'inline-flex h-full items-center rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap',
                                    tableGroupBy === 'job_title'
                                        ? 'bg-[var(--surface)] text-[var(--accent-strong)] shadow-2xs'
                                        : 'text-gray-600 hover:text-gray-900',
                                )}
                            >
                                By job title
                            </button>
                        </div>
                        <div className="relative min-w-[12rem] flex-1 sm:min-w-[16rem]">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" aria-hidden="true" />
                            <input
                                type="search"
                                placeholder="Search by company, job title, or location...."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onFocus={() => setSearchFocused(true)}
                                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                                className="block w-full h-10 pl-9 pr-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                                autoComplete="off"
                            />
                            {searchFocused && searchSuggestions.length > 0 && (
                                <ul
                                    className="absolute left-0 right-0 top-full mt-1 py-1 bg-white rounded-lg border border-gray-200 shadow-lg z-10 max-h-48 overflow-y-auto"
                                    role="listbox"
                                >
                                    {searchSuggestions.map((s) => (
                                        <li
                                            key={s}
                                            role="option"
                                            tabIndex={0}
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                setSearchQuery(s);
                                                setSearchFocused(false);
                                            }}
                                            className="px-4 py-2 text-sm text-gray-700 hover:bg-indigo-50 cursor-pointer"
                                        >
                                            {s}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={statusFilter}
                                onChange={(e) => {
                                    setStatusFilter(e.target.value);
                                    setPage(1);
                                }}
                                className="h-10 shrink-0 px-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                            >
                                <option value="all">All Status</option>
                                {JOB_STATUS_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={deptFilter}
                                onChange={(e) => {
                                    setDeptFilter(e.target.value);
                                    setPage(1);
                                }}
                                className="h-10 shrink-0 px-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                            >
                                <option value="all">All Locations</option>
                                {locationSelectOptions.map((loc) => (
                                    <option key={loc} value={loc}>
                                        {loc}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={typeFilter}
                                onChange={(e) => {
                                    setTypeFilter(e.target.value);
                                    setPage(1);
                                }}
                                className="h-10 shrink-0 px-3 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                            >
                                <option value="all">All Types</option>
                                {JOB_TYPE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                            <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 transition hover:bg-gray-50">
                                <input
                                    type="checkbox"
                                    checked={showArchived}
                                    onChange={(e) => {
                                        const checked = e.target.checked;
                                        setShowArchived(checked);
                                        if (checked) setShowDeleted(false);
                                        setPage(1);
                                    }}
                                    className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)]"
                                />
                                <span className="whitespace-nowrap font-medium">Show archived</span>
                            </label>
                            <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 transition hover:bg-gray-50">
                                <input
                                    type="checkbox"
                                    checked={showDeleted}
                                    onChange={(e) => {
                                        const checked = e.target.checked;
                                        setShowDeleted(checked);
                                        if (checked) setShowArchived(false);
                                        setPage(1);
                                    }}
                                    className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)]"
                                />
                                <span className="whitespace-nowrap font-medium">Show deleted</span>
                            </label>
                        </div>
                    </div>
                </div>
            </div>

            {/* Error */}
            {error && (
                <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">
                    {error}
                </div>
            )}

            {/* Table */}
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px]">
                        <thead className={TABLE_HEADER_CLASS}>
                            <tr className={TABLE_HEADER_BORDER_CLASS}>
                                <th className="w-10 bg-[var(--surface-muted)] px-4 py-3" />
                                {config.showShortlisted ? (
                                    // TODO(Job Benchpool): Implement shortlisted logic once backend APIs are available.
                                    <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Short Listed</th>
                                ) : null}
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Company / Job Title</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>
                                    <TableSortHeader
                                        label="Updated"
                                        sortKey={JOBS_LIST_ACTIVITY_SORT_KEY}
                                        sort={columnSort}
                                        onSort={toggleColumnSort}
                                        align="left"
                                    />
                                </th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Notes</th>
                                <th className={cn('text-center', TABLE_HEAD_CELL_CLASS)}>JD</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Job Refer Links</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Location</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Salary min</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Salary max</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Years exp.</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Type</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Status</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Job Owner</th>
                                <th className={cn('text-left', TABLE_HEAD_CELL_CLASS)}>Applicants</th>
                                <th className={cn(TABLE_ACTIONS_HEAD_CLASS, TABLE_HEAD_CELL_CLASS, 'min-w-[148px] pr-4')}>
                                    Actions
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {isLoading ? (
                                <tr>
                                    <td colSpan={tableColSpan} className="px-4 py-12 text-center text-sm text-gray-500">
                                        Loading jobs...
                                    </td>
                                </tr>
                            ) : tableGroupEntries.length === 0 ? (
                                <tr>
                                    <td colSpan={tableColSpan} className="px-4 py-12 text-center text-sm text-gray-500">
                                        {showDeleted
                                            ? 'No deleted jobs found.'
                                            : showArchived
                                                ? 'No archived jobs found.'
                                                : 'No jobs found.'}
                                    </td>
                                </tr>
                            ) : tableGroupBy === 'company' ? (
                                tableGroupEntries.map(([companyName, companyJobs]) => {
                                    const firstJob = newestJobByCreatedAt(companyJobs);
                                    const latestActivityJob = newestJobByActivityAt(companyJobs);
                                    const isCompanyExpanded = expandedCompanies.has(companyName);
                                    const openingsCount = companyJobs.length;
                                    const groupActivityAt =
                                        companyGroups?.find((g) => g.company_name === companyName)
                                            ?.last_activity_at ??
                                        jobListActivityDisplayAt(latestActivityJob);
                                    const companyActivityLabel = formatJobUpdatedAt(groupActivityAt);

                                    return (
                                        <React.Fragment key={`company-${companyName}`}>
                                            <tr className="group border-b border-gray-100 hover:bg-gray-50/50 transition-colors">
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCompany(companyName)}
                                                        className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                                        aria-label={isCompanyExpanded ? 'Collapse' : 'Expand'}
                                                    >
                                                        {isCompanyExpanded ? (
                                                            <ChevronDown className="h-4 w-4" />
                                                        ) : (
                                                            <ChevronRight className="h-4 w-4" />
                                                        )}
                                                    </button>
                                                </td>
                                                {config.showShortlisted ? (
                                                    // TODO(Job Benchpool): Implement shortlisted logic once backend APIs are available.
                                                    <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                ) : null}
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCompany(companyName)}
                                                        className="flex items-center gap-3 w-full text-left hover:opacity-80 transition-opacity cursor-pointer"
                                                    >
                                                        <div className="h-9 w-9 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-bold text-sm shrink-0">
                                                            {getInitials(companyName)}
                                                        </div>
                                                        <div>
                                                            <span className="font-medium text-gray-900 block">{companyName}</span>
                                                            <span className="text-xs text-gray-500">
                                                                {openingsCount} opening{openingsCount !== 1 ? 's' : ''}
                                                            </span>
                                                        </div>
                                                    </button>
                                                </td>
                                                <td
                                                    className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap"
                                                    title={companyActivityLabel}
                                                >
                                                    {companyActivityLabel}
                                                </td>
                                                <td className="px-4 py-3 text-sm text-gray-500">—</td>
                                                <td className="px-4 py-3 text-center text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{firstJob.job_location ?? '—'}</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobType(firstJob.job_type)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobStatus(firstJob.status)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobOwner(firstJob)}</td>
                                                <td className="px-4 py-3">
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        onClick={() => toggleCompany(companyName)}
                                                    >
                                                        {openingsCount} Openings
                                                    </Button>
                                                </td>
                                                {renderCompanyActionCell(
                                                    companyName,
                                                    companyJobs,
                                                    'bg-white group-hover:bg-gray-50/50',
                                                )}
                                            </tr>
                                            {isCompanyExpanded &&
                                                [...companyJobs]
                                                    .sort(compareExpandedJobs)
                                                    .map((job) =>
                                                        renderJobDataRow(job, 'px-4 py-2 pl-8', false),
                                                    )}
                                        </React.Fragment>
                                    );
                                })
                            ) : (
                                tableGroupEntries.map(([groupKey, groupJobs]) => {
                                    const firstJob = groupJobs[0];
                                    const latestActivityJob = newestJobByActivityAt(groupJobs);
                                    const jobId = firstJob.id;
                                    const isExpanded = expandedRows.has(jobId);
                                    const openingsCount = groupJobs.length;

                                    return (
                                        <React.Fragment key={`job_title-${groupKey}`}>
                                            <tr className="group border-b border-gray-100 hover:bg-gray-50/50 transition-colors">
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleRow(jobId)}
                                                        className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                                        aria-label={isExpanded ? 'Collapse' : 'Expand'}
                                                    >
                                                        {isExpanded ? (
                                                            <ChevronDown className="h-4 w-4" />
                                                        ) : (
                                                            <ChevronRight className="h-4 w-4" />
                                                        )}
                                                    </button>
                                                </td>
                                                {config.showShortlisted ? (
                                                    // TODO(Job Benchpool): Implement shortlisted logic once backend APIs are available.
                                                    <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                ) : null}
                                                <td className="px-4 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleRow(jobId)}
                                                        className="flex items-center gap-3 w-full text-left hover:opacity-80 transition-opacity cursor-pointer"
                                                    >
                                                        <div className="h-9 w-9 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-bold text-sm shrink-0">
                                                            {getInitials(groupKey)}
                                                        </div>
                                                        <div>
                                                            <span className="font-medium text-gray-900 block">{groupKey}</span>
                                                            <span className="text-xs text-gray-500">
                                                                {openingsCount} opening{openingsCount !== 1 ? 's' : ''}
                                                            </span>
                                                        </div>
                                                    </button>
                                                </td>
                                                <td
                                                    className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap"
                                                    title={formatJobUpdatedAt(jobListActivityDisplayAt(latestActivityJob))}
                                                >
                                                    {formatJobUpdatedAt(jobListActivityDisplayAt(latestActivityJob))}
                                                </td>
                                                <td className="px-4 py-3 text-sm text-gray-500">—</td>
                                                <td className="px-4 py-3 text-center text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{firstJob.job_location ?? '—'}</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-400">—</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobType(firstJob.job_type)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobStatus(firstJob.status)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatJobOwner(firstJob)}</td>
                                                <td className="px-4 py-3">
                                                    <Button
                                                        variant="secondary"
                                                        size="sm"
                                                        onClick={() => toggleRow(jobId)}
                                                    >
                                                        {openingsCount} Openings
                                                    </Button>
                                                </td>
                                                {renderTitleGroupActionCell(
                                                    groupJobs,
                                                    firstJob,
                                                    'bg-white group-hover:bg-gray-50/50',
                                                )}
                                            </tr>
                                            {isExpanded &&
                                                [...groupJobs]
                                                    .sort(compareExpandedJobs)
                                                    .map((job) =>
                                                        renderJobDataRow(job, 'px-4 py-2 pl-12', true),
                                                    )}
                                        </React.Fragment>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                <TablePagination
                    currentPage={page}
                    totalCount={totalCount}
                    pageSize={listPageSize}
                    onPageChange={setPage}
                    entityLabel={tableGroupBy === 'company' && companyGroups ? 'companies' : 'jobs'}
                    isLoading={isLoading}
                />
            </div>

            {showAddModal && (
                <PostNewJobModal
                    initialData={editingJob}
                    preselectedLeadId={preselectedLeadId}
                    onClose={() => {
                        setShowAddModal(false);
                        setEditingJob(null);
                        setPreselectedLeadId(undefined);
                    }}
                    onSuccess={(savedJob) => {
                        setJobs((prev) => {
                            const exists = prev.some((item) => item.id === savedJob.id);
                            return exists
                                ? prev.map((item) => (item.id === savedJob.id ? savedJob : item))
                                : [savedJob, ...prev];
                        });
                        fetchJobs();
                        void refreshDashboardStats();
                    }}
                />
            )}

            {/* Stats Detail Modal */}
            {detailModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50">
                    <div className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[80vh] flex flex-col">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                            <h2 className="text-lg font-semibold text-gray-900">
                                {detailModal === 'companies' && 'Companies'}
                                {detailModal === 'openPositions' && 'Open Positions'}
                                {detailModal === 'jobs' && 'All Jobs'}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setDetailModal(null)}
                                className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                                aria-label="Close"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <div className="overflow-y-auto flex-1 px-6 py-4">
                            {detailModal === 'companies' && (
                                <ul className="space-y-3">
                                    {Object.entries(groupedByCompany).map(([companyName, companyJobs]) => (
                                        <li
                                            key={companyName}
                                            className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0"
                                        >
                                            <span className="font-medium text-gray-900">{companyName}</span>
                                            <span className="text-sm text-gray-500">{companyJobs.length} job{companyJobs.length !== 1 ? 's' : ''}</span>
                                        </li>
                                    ))}
                                    {Object.keys(groupedByCompany).length === 0 && (
                                        <p className="text-sm text-gray-500 py-4">No companies yet.</p>
                                    )}
                                </ul>
                            )}
                            {(detailModal === 'openPositions' || detailModal === 'jobs') && (
                                <ul className="space-y-3">
                                    {jobs.map((job) => (
                                        <li
                                            key={job.id}
                                            className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0"
                                        >
                                            <div>
                                                <span className="font-medium text-gray-900 block">
                                                    {job.client_job_designation ?? job.industry_designation ?? 'Untitled'}
                                                </span>
                                                <span className="text-xs text-gray-500">
                                                    {job.lead?.company_name ?? '—'} · {job.job_location ?? '—'}
                                                </span>
                                            </div>
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    router.push(`/jobs/${job.id}`);
                                                    setDetailModal(null);
                                                }}
                                            >
                                                View
                                            </Button>
                                        </li>
                                    ))}
                                    {jobs.length === 0 && (
                                        <p className="text-sm text-gray-500 py-4">No jobs yet.</p>
                                    )}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {archiveConfirmCopy ? (
                <ConfirmDialog
                    open={archiveConfirm !== null}
                    title={archiveConfirmCopy.title}
                    message={archiveConfirmCopy.message}
                    confirmLabel={archiveSubmitting ? 'Please wait…' : archiveConfirmCopy.confirmLabel}
                    confirmVariant={archiveConfirmCopy.confirmVariant}
                    onConfirm={() => void handleArchiveConfirm()}
                    onCancel={() => {
                        if (!archiveSubmitting) setArchiveConfirm(null);
                    }}
                />
            ) : null}

            {deleteConfirm ? (
                <ConfirmDialog
                    open={deleteConfirm !== null}
                    title="Delete job"
                    message={`Move "${deleteConfirm.title}" to deleted jobs? The job, its JD file, notes, interviews, and shortlist links are kept and can be restored until permanently removed after the retention period.`}
                    confirmLabel={deleteSubmitting ? 'Deleting…' : 'Delete'}
                    confirmVariant="danger"
                    confirmDisabled={deleteSubmitting}
                    cancelDisabled={deleteSubmitting}
                    onConfirm={() => void handleDeleteConfirm()}
                    onCancel={() => {
                        if (!deleteSubmitting) setDeleteConfirm(null);
                    }}
                />
            ) : null}

            {restoreDeletedConfirm ? (
                <ConfirmDialog
                    open={restoreDeletedConfirm !== null}
                    title="Restore deleted job"
                    message={`Restore "${restoreDeletedConfirm.title}" to the active jobs list? Its JD file and related data will be available again.`}
                    confirmLabel={restoreDeletedSubmitting ? 'Restoring…' : 'Restore'}
                    confirmVariant="default"
                    confirmDisabled={restoreDeletedSubmitting}
                    cancelDisabled={restoreDeletedSubmitting}
                    onConfirm={() => void handleRestoreDeletedConfirm()}
                    onCancel={() => {
                        if (!restoreDeletedSubmitting) setRestoreDeletedConfirm(null);
                    }}
                />
            ) : null}

            {config.showShortlisted ? (
                <>
                    {/* TODO(Job Benchpool): Implement shortlisted logic once backend APIs are available. */}
                    <RelatedJobOpeningsModal
                        open={relatedOpeningsModal !== null}
                        onClose={() => setRelatedOpeningsModal(null)}
                        companyName={
                            relatedOpeningsModal?.anchor.lead?.company_name ??
                            jobCompanyKey(relatedOpeningsModal?.anchor ?? ({} as Job)) ??
                            '—'
                        }
                        jobTitle={
                            relatedOpeningsModal?.anchor.client_job_designation ??
                            relatedOpeningsModal?.anchor.industry_designation ??
                            '—'
                        }
                        openings={relatedOpeningsModal?.openings ?? []}
                        bestMatchCounts={bestMatchCounts}
                        countsLoading={bestMatchCountsLoading}
                        onOpenShortListed={openBestMatchesFromRelated}
                    />

                    <JobBestMatchesModal
                        key={bestMatchesModalJob?.id ?? 'closed'}
                        job={bestMatchesModalJob}
                        open={bestMatchesModalJob !== null}
                        onClose={() => setBestMatchesModalJob(null)}
                        onPipelineChanged={handleScreeningPipelineChanged}
                    />
                </>
            ) : null}

            <JobNotesModal
                open={jobNotesModal !== null}
                jobId={jobNotesModal?.jobId ?? 0}
                jobTitle={jobNotesModal?.jobTitle}
                onClose={() => setJobNotesModal(null)}
            />

            <JobReferLinksModal
                open={jobReferLinksModal !== null}
                jobId={jobReferLinksModal?.jobId ?? 0}
                jobTitle={jobReferLinksModal?.jobTitle}
                initialLinks={jobReferLinksModal?.links ?? []}
                onClose={() => setJobReferLinksModal(null)}
                onSaved={(updated) => {
                    setJobs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
                }}
            />
        </div>
    );
}
