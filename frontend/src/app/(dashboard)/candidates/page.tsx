'use client';

import { useState, useEffect, Suspense, useCallback, useRef, type ReactNode } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
    Search, Filter, Download, Eye, FileEdit, Trash2, Mail, Check,
    X, ChevronDown, ChevronUp, Plus, Loader2, Upload, FileText, ScrollText
} from 'lucide-react';
import {
    candidateService,
    Candidate,
    CreateCandidatePayload,
    type CandidateListQueryParams,
} from '@/modules/candidates/services/candidateService';
import { AutosuggestFilterInput } from '@/modules/candidates/components/AutosuggestFilterInput';
import { ContactCandidatePanel, type ContactPanelTab } from '@/modules/candidates/components/ContactCandidatePanel';
import { extractValidationFieldErrors, getApiError } from '@/lib/apiUtils';
import {
    isValidEmail,
    validateCandidateForm,
    validateCandidateFormField,
    type CandidateFormFieldKey,
} from '@/modules/candidates/validation/candidateValidation';
import { cn } from '@/lib/utils';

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

const getInitials = (name: string) => {
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
};

const STATUS_CONFIG: Record<string, { label: string; dot: string; bg: string; text: string }> = {
    new:          { label: 'New',          dot: 'bg-slate-400',   bg: 'bg-slate-100',   text: 'text-slate-600'   },
    contacted:    { label: 'Contacted',    dot: 'bg-sky-500',     bg: 'bg-sky-100',     text: 'text-sky-700'     },
    responded:    { label: 'Responded',    dot: 'bg-teal-500',    bg: 'bg-teal-100',    text: 'text-teal-700'    },
    screening:    { label: 'Screening',    dot: 'bg-amber-500',   bg: 'bg-amber-100',   text: 'text-amber-700'   },
    submitted:    { label: 'Submitted',    dot: 'bg-blue-500',    bg: 'bg-blue-100',    text: 'text-blue-700'    },
    shortlisted:  { label: 'Shortlisted',  dot: 'bg-violet-500',  bg: 'bg-violet-100',  text: 'text-violet-700'  },
    interviewing: { label: 'Interview',    dot: 'bg-purple-600',  bg: 'bg-purple-100',  text: 'text-purple-700'  },
    offer:        { label: 'Offer',        dot: 'bg-green-500',   bg: 'bg-green-100',   text: 'text-green-700'   },
    hired:        { label: 'Hired',        dot: 'bg-emerald-600', bg: 'bg-emerald-100', text: 'text-emerald-700' },
    rejected:     { label: 'Rejected',     dot: 'bg-red-500',     bg: 'bg-red-100',     text: 'text-red-600'     },
    archived:     { label: 'Archived',     dot: 'bg-stone-400',   bg: 'bg-stone-100',   text: 'text-stone-500'   },
};

const StatusBadge = ({ status }: { status: string }) => {
    const key = (status || '').toLowerCase();
    const cfg = STATUS_CONFIG[key] ?? { label: status || 'Unknown', dot: 'bg-gray-400', bg: 'bg-gray-100', text: 'text-gray-600' };
    return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold ${cfg.bg} ${cfg.text}`}>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
            {cfg.label}
        </span>
    );
};

const SOURCE_LABELS: Record<string, string> = {
    manual: 'Manual',
    linkedin: 'LinkedIn',
    email: 'Email',
    referral: 'Referral',
    job_portal: 'Job Portal',
    website: 'Website',
    other: 'Other',
};

// ─── Add Candidate Modal ──────────────────────────────────────────────────────

const STATUS_OPTIONS = [
    { value: 'new', label: 'New' },
    { value: 'contacted', label: 'Contacted' },
    { value: 'responded', label: 'Responded' },
    { value: 'screening', label: 'Screening' },
    { value: 'submitted', label: 'Submitted to Client' },
    { value: 'shortlisted', label: 'Shortlisted' },
    { value: 'interviewing', label: 'Interviewing' },
    { value: 'offer', label: 'Offer' },
    { value: 'hired', label: 'Hired' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'archived', label: 'Archived' },
];

const SOURCE_OPTIONS = [
    { value: 'manual', label: 'Manual Entry' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'email', label: 'Email' },
    { value: 'referral', label: 'Referral' },
    { value: 'job_portal', label: 'Job Portal' },
    { value: 'website', label: 'Company Website' },
    { value: 'other', label: 'Other' },
];

const IC = 'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500';
const IC_ERR = 'w-full px-3 py-2.5 text-sm border border-red-400 rounded-lg bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-400';
const LC = 'block text-xs font-semibold text-gray-600 mb-1';
const FILE_INPUT =
    'block w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100 file:cursor-pointer cursor-pointer';

const DOC_ACCEPT =
    '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const DOC_ACTION_PREVIEW =
    'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-gray-200 text-gray-700 bg-white hover:bg-gray-50 transition disabled:opacity-40 disabled:pointer-events-none';
const DOC_ACTION_REMOVE =
    'inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-red-200 text-red-600 bg-white hover:bg-red-50 transition';

function resolveMediaUrl(href: string): string {
    const trimmed = href.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    const base = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '');
    const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `${base}${path}`;
}

function isApiHostedUrl(absoluteUrl: string): boolean {
    try {
        const apiBase = new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000');
        const target = new URL(absoluteUrl);
        return apiBase.origin === target.origin;
    } catch {
        return false;
    }
}

/**
 * Open a saved file URL in a new tab. Must open a window synchronously (user click),
 * then assign its location after fetch — otherwise popup blockers block `window.open`
 * that runs after `await fetch`.
 */
function openSavedDocumentInNewTab(absoluteUrl: string) {
    if (!isApiHostedUrl(absoluteUrl)) {
        window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    const token = typeof window !== 'undefined' ? window.localStorage.getItem('token') : null;
    if (!token) {
        window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    const newTab = window.open('about:blank', '_blank', 'noopener,noreferrer');
    if (!newTab) {
        window.open(absoluteUrl, '_blank', 'noopener,noreferrer');
        return;
    }
    try {
        newTab.document.title = 'Loading…';
    } catch {
        /* cross-origin blank may throw in some browsers */
    }
    void (async () => {
        try {
            const res = await fetch(absoluteUrl, { headers: { Authorization: `Bearer ${token}` } });
            if (!res.ok) throw new Error('fetch failed');
            const blob = await res.blob();
            const u = URL.createObjectURL(blob);
            newTab.location.href = u;
        } catch {
            newTab.location.href = absoluteUrl;
        }
    })();
}

function TableDocumentOpenButton({
    url,
    title,
    children,
}: {
    url?: string | null;
    title: string;
    children: ReactNode;
}) {
    if (!url?.trim()) {
        return <span className="text-gray-300">—</span>;
    }
    return (
        <button
            type="button"
            title={title}
            onClick={(e) => {
                e.stopPropagation();
                openSavedDocumentInNewTab(resolveMediaUrl(url));
            }}
            className="inline-flex items-center justify-center rounded-lg p-1.5 text-purple-600 hover:bg-purple-50 transition-colors"
        >
            {children}
        </button>
    );
}

function CandidateDocumentSlot({
    label,
    file,
    onFileChange,
    savedUrl,
    stripSaved,
    onStripSaved,
    error,
    inputKey,
}: {
    label: ReactNode;
    file: File | null;
    onFileChange: (f: File | null) => void;
    savedUrl?: string | null;
    stripSaved: boolean;
    onStripSaved: () => void;
    error?: string;
    inputKey: number;
}) {
    const hasSavedShowing = Boolean(savedUrl && !stripSaved);
    const canPreview = Boolean(file || hasSavedShowing);
    const displayName = file?.name ?? (hasSavedShowing ? (savedUrl?.split('/').pop() || 'Saved file') : null);

    const handlePreview = () => {
        if (file) {
            const u = URL.createObjectURL(file);
            const opened = window.open(u, '_blank', 'noopener,noreferrer');
            if (!opened) URL.revokeObjectURL(u);
            /* Do not revoke while the preview tab may still be using the blob URL */
            return;
        }
        if (savedUrl && !stripSaved) {
            openSavedDocumentInNewTab(resolveMediaUrl(savedUrl));
        }
    };

    const handleRemove = () => {
        if (file) {
            onFileChange(null);
            return;
        }
        if (hasSavedShowing) onStripSaved();
    };

    const showRemove = Boolean(file || hasSavedShowing);

    return (
        <div>
            <label className={`${LC} inline-flex items-center gap-1.5`}>{label}</label>
            <input
                key={inputKey}
                type="file"
                accept={DOC_ACCEPT}
                onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
                className={FILE_INPUT}
            />
            {displayName && (
                <p className="text-xs text-gray-500 mt-1 truncate" title={displayName}>
                    {displayName}
                </p>
            )}
            <div className="flex flex-wrap items-center gap-2 mt-2">
                <button type="button" onClick={handlePreview} disabled={!canPreview} className={DOC_ACTION_PREVIEW}>
                    <Eye className="w-3.5 h-3.5" aria-hidden />
                    Preview
                </button>
                {showRemove && (
                    <button type="button" onClick={handleRemove} className={DOC_ACTION_REMOVE}>
                        <Trash2 className="w-3.5 h-3.5" aria-hidden />
                        Remove
                    </button>
                )}
            </div>
            {stripSaved && savedUrl && (
                <p className="text-[11px] text-amber-600 mt-1.5">Saved document will be removed when you save.</p>
            )}
            {error && <p className="text-xs text-red-500 mt-0.5">{error}</p>}
        </div>
    );
}

/** Resume upload in Add/Edit candidate modal header — hidden input + styled surface (no native file widget in the chrome). */
function AddCandidateModalResumeCard({
    file,
    onFileChange,
    savedUrl,
    stripSaved,
    onStripSaved,
    onCancelStrip,
    error,
    inputKey,
}: {
    file: File | null;
    onFileChange: (f: File | null) => void;
    savedUrl?: string | null;
    stripSaved: boolean;
    onStripSaved: () => void;
    /** Undo “remove on save” without closing the modal. */
    onCancelStrip?: () => void;
    error?: string;
    inputKey: number;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const hasSavedShowing = Boolean(savedUrl && !stripSaved);
    const canPreview = Boolean(file || hasSavedShowing);
    const displayName = file?.name ?? (hasSavedShowing ? (savedUrl?.split('/').pop() || 'Saved resume') : null);
    const hasAttachment = Boolean(file || hasSavedShowing);
    const subtitle =
        stripSaved && savedUrl
            ? 'Marked for removal on save — attach a file to replace.'
            : displayName ?? 'PDF, Word — attach a file';

    const handlePreview = () => {
        if (file) {
            const u = URL.createObjectURL(file);
            const opened = window.open(u, '_blank', 'noopener,noreferrer');
            if (!opened) URL.revokeObjectURL(u);
            return;
        }
        if (savedUrl && !stripSaved) {
            openSavedDocumentInNewTab(resolveMediaUrl(savedUrl));
        }
    };

    const handleRemove = () => {
        if (file) {
            onFileChange(null);
            return;
        }
        if (hasSavedShowing) onStripSaved();
    };

    return (
        <div className="w-full min-w-0 sm:w-[min(100%,17.5rem)] shrink-0">
            <div
                className={cn(
                    'rounded-xl border p-3 shadow-sm transition-colors',
                    error
                        ? 'border-red-200 bg-red-50/40'
                        : 'border-gray-200/90 bg-gradient-to-b from-gray-50/90 to-white'
                )}
            >
                <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                            <FileText className="h-4 w-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                            <p className="text-xs font-semibold text-gray-900">Resume</p>
                            <p
                                className={cn(
                                    'text-[11px] leading-snug truncate',
                                    stripSaved && savedUrl ? 'text-amber-700/90' : 'text-gray-500'
                                )}
                                title={subtitle}
                            >
                                {subtitle}
                            </p>
                        </div>
                    </div>
                    {stripSaved && savedUrl ? (
                        <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                            Removing
                        </span>
                    ) : hasAttachment ? (
                        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                            Attached
                        </span>
                    ) : null}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <input
                        key={inputKey}
                        ref={inputRef}
                        type="file"
                        accept={DOC_ACCEPT}
                        className="sr-only"
                        onChange={(e) => {
                            onFileChange(e.target.files?.[0] ?? null);
                            e.target.value = '';
                        }}
                    />
                    <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-purple-700 shadow-sm hover:bg-purple-50/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                    >
                        <Upload className="h-3.5 w-3.5" aria-hidden />
                        {hasAttachment ? 'Replace' : 'Attach file'}
                    </button>
                    <button
                        type="button"
                        onClick={handlePreview}
                        disabled={!canPreview}
                        title="Preview"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-sm hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-1"
                    >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only">Preview resume</span>
                    </button>
                    {(file || hasSavedShowing) && (
                        <button
                            type="button"
                            onClick={handleRemove}
                            title="Remove"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-white text-red-600 shadow-sm hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-1"
                        >
                            <Trash2 className="h-4 w-4" aria-hidden />
                            <span className="sr-only">Remove resume</span>
                        </button>
                    )}
                </div>
            </div>
            {stripSaved && savedUrl && (
                <div className="mt-1.5 flex flex-col gap-1">
                    <p className="text-[11px] text-amber-800">Saved resume will be removed when you save.</p>
                    {onCancelStrip && (
                        <button
                            type="button"
                            onClick={onCancelStrip}
                            className="self-start text-[11px] font-semibold text-purple-700 hover:text-purple-900 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded"
                        >
                            Keep saved resume
                        </button>
                    )}
                </div>
            )}
            {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
        </div>
    );
}

function SectionTitle({ title }: { title: string }) {
    return <h3 className="text-xs font-bold text-purple-700 uppercase tracking-wider mb-3 pb-1 border-b border-purple-100">{title}</h3>;
}

const CANDIDATES_TABLE_COL_COUNT = 23;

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

function toDateInputValue(raw: string | null | undefined): string {
    if (raw == null || raw === '') return '';
    return String(raw).slice(0, 10);
}

function summarizeListItems(items: string[] | undefined, maxShow = 2): { text: string; title: string } {
    if (!items?.length) return { text: '—', title: '' };
    const title = items.join(', ');
    if (items.length <= maxShow) return { text: title, title };
    const shown = items.slice(0, maxShow).join(', ');
    return { text: `${shown} +${items.length - maxShow}`, title };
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
    status: string;
    source: string;
    years_of_experience: string;
    expected_joining: string;
};

type InlineEditableField =
    | 'full_name'
    | 'primary_email'
    | 'status'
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
    | 'expected_joining';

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
        status: candidate.status || 'new',
        source: candidate.source || 'manual',
        years_of_experience:
            candidate.years_of_experience != null && candidate.years_of_experience !== undefined
                ? String(candidate.years_of_experience)
                : '',
        expected_joining: toDateInputValue(candidate.expected_joining ?? undefined),
    };
}

function buildCandidateForm(source?: Partial<Candidate>): CreateCandidatePayload {
    return {
        full_name: source?.full_name || '',
        primary_email: source?.primary_email || '',
        secondary_emails: [...(source?.secondary_emails || [])],
        phone: source?.phone || '',
        current_location: source?.current_location || '',
        preferred_location: source?.preferred_location || '',
        current_title: source?.current_title || '',
        current_company: source?.current_company || '',
        current_designation: source?.current_designation || '',
        designation_applied_for: source?.designation_applied_for || source?.job_applied_for || '',
        industry_designation: source?.industry_designation || '',
        years_of_experience: source?.years_of_experience ?? undefined,
        current_ctc: source?.current_ctc ?? undefined,
        expected_ctc: source?.expected_ctc ?? undefined,
        notice_period: source?.notice_period || '',
        expected_joining: toDateInputValue(source?.expected_joining ?? undefined) || undefined,
        linkedin_url: source?.linkedin_url || source?.linkedin_profile || '',
        github_url: source?.github_url || '',
        portfolio_url: source?.portfolio_url || '',
        status: source?.status || 'new',
        source: source?.source || 'manual',
        skills: [...(source?.skills || [])],
        tags: [...(source?.tags || [])],
        notes: source?.notes || '',
    };
}

function AddCandidateModal({ onClose, onSuccess, initialData }: { onClose: () => void; onSuccess: (c: Candidate, isEdit?: boolean) => void; initialData?: Candidate; }) {
    const [form, setForm] = useState<CreateCandidatePayload>(buildCandidateForm(initialData));
    const [secondaryEmailInput, setSecondaryEmailInput] = useState('');
    const [skillInput, setSkillInput] = useState('');
    const [tagInput, setTagInput] = useState('');
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [offerLetterFile, setOfferLetterFile] = useState<File | null>(null);
    const [stripExistingResume, setStripExistingResume] = useState(false);
    const [stripExistingOfferLetter, setStripExistingOfferLetter] = useState(false);
    const [resumeInputKey, setResumeInputKey] = useState(0);
    const [offerLetterInputKey, setOfferLetterInputKey] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [detailDocUrls, setDetailDocUrls] = useState<{ resume?: string | null; offer_letter?: string | null }>({});

    useEffect(() => {
        setForm(buildCandidateForm(initialData));
        setSecondaryEmailInput('');
        setSkillInput('');
        setTagInput('');
        setResumeFile(null);
        setOfferLetterFile(null);
        setStripExistingResume(false);
        setStripExistingOfferLetter(false);
        setErrors({});

        if (!initialData?.id) {
            setLoadingDetail(false);
            return;
        }

        let cancelled = false;
        setLoadingDetail(true);

        (async () => {
            try {
                const c = await candidateService.getCandidate(initialData.id);
                if (!cancelled) setForm(buildCandidateForm(c));
            } catch {
                /* Keep lightweight row data if detail fetch fails */
            } finally {
                if (!cancelled) setLoadingDetail(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [initialData]);

    useEffect(() => {
        if (!initialData?.id) {
            setDetailDocUrls({});
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const c = await candidateService.getCandidate(initialData.id);
                if (!cancelled) {
                    setDetailDocUrls({
                        resume: c.resume ?? null,
                        offer_letter: c.offer_letter ?? null,
                    });
                }
            } catch {
                if (!cancelled) setDetailDocUrls({});
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [initialData?.id]);

    const upd = (k: keyof CreateCandidatePayload, v: any) => {
        setForm(p => ({ ...p, [k]: v }));
        setErrors(p => ({ ...p, [k]: '' }));
    };

    const blurValidate = (field: CandidateFormFieldKey) => {
        const msg = validateCandidateFormField(field, form, secondaryEmailInput);
        setErrors((p) => ({ ...p, [field]: msg ?? '' }));
    };

    const addSkill = () => {
        const v = skillInput.trim();
        if (v && !form.skills?.includes(v)) { upd('skills', [...(form.skills || []), v]); setSkillInput(''); }
    };
    const addSecondaryEmail = () => {
        const raw = secondaryEmailInput.trim();
        const v = raw.toLowerCase();
        if (!raw) return;
        if (!isValidEmail(raw)) {
            setErrors((p) => ({ ...p, secondary_email_input: 'Enter a valid email address (e.g. name@example.com).' }));
            return;
        }
        setErrors((p) => ({ ...p, secondary_email_input: '' }));
        if (form.secondary_emails?.includes(v)) {
            setErrors((p) => ({ ...p, secondary_email_input: 'This email is already listed.' }));
            return;
        }
        if (v === form.primary_email?.trim().toLowerCase()) {
            setErrors((p) => ({ ...p, secondary_email_input: 'This matches the primary email.' }));
            return;
        }
        upd('secondary_emails', [...(form.secondary_emails || []), v]);
        setSecondaryEmailInput('');
    };
    const addTag = () => {
        const v = tagInput.trim();
        if (v && !form.tags?.includes(v)) { upd('tags', [...(form.tags || []), v]); setTagInput(''); }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs = validateCandidateForm(form, secondaryEmailInput);
        if (Object.keys(errs).length) {
            setErrors(errs as Record<string, string>);
            return;
        }
        setSubmitting(true);
        try {
            const files =
                resumeFile || offerLetterFile
                    ? { resume: resumeFile || undefined, offer_letter: offerLetterFile || undefined }
                    : undefined;
            const documentClears =
                initialData && initialData.id
                    ? {
                          clearResume: stripExistingResume && !resumeFile,
                          clearOfferLetter: stripExistingOfferLetter && !offerLetterFile,
                      }
                    : undefined;
            if (initialData && initialData.id) {
                const updated = await candidateService.updateCandidate(
                    initialData.id,
                    form,
                    files,
                    documentClears,
                );
                onSuccess(updated as Candidate, true);
            } else {
                const created = await candidateService.createCandidate(form, files);
                onSuccess(created as Candidate, false);
            }
            onClose();
        } catch (err) {
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const apiErrs: Record<string, string> = extractValidationFieldErrors(data);
            if (Object.keys(apiErrs).length === 0) {
                apiErrs.general = getApiError(err) || 'Failed to save candidate.';
            }
            setErrors(apiErrs);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>

                {/* Header */}
                <div className="relative shrink-0 border-b border-gray-100 px-6 pb-5 pt-5 sm:pt-6">
                    <button
                        type="button"
                        onClick={onClose}
                        className="absolute right-4 top-4 rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2"
                        aria-label="Close"
                    >
                        <X className="h-5 w-5" />
                    </button>
                    <div className="flex flex-col gap-4 pr-10 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:pr-12">
                        <div className="min-w-0 flex-1">
                            <h2 className="text-lg font-bold tracking-tight text-gray-900">
                                {initialData ? 'Edit Candidate' : 'Add New Candidate'}
                            </h2>
                            <p className="mt-1 text-sm leading-relaxed text-gray-500">
                                {initialData
                                    ? 'Update the candidate profile details'
                                    : 'Fill in the details to create a candidate profile'}
                            </p>
                        </div>
                        <AddCandidateModalResumeCard
                            file={resumeFile}
                            onFileChange={(f) => {
                                setResumeFile(f);
                                if (f) setStripExistingResume(false);
                                if (!f) setResumeInputKey((k) => k + 1);
                                setErrors((p) => ({ ...p, resume: '' }));
                            }}
                            savedUrl={detailDocUrls.resume ?? initialData?.resume}
                            stripSaved={stripExistingResume}
                            onStripSaved={() => setStripExistingResume(true)}
                            onCancelStrip={() => setStripExistingResume(false)}
                            error={errors.resume}
                            inputKey={resumeInputKey}
                        />
                    </div>
                </div>

                {/* Body */}
                <form id="add-candidate-form" noValidate onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-6 flex-1">
                    {errors.general && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{errors.general}</div>}
                    {loadingDetail && <div className="p-3 bg-purple-50 border border-purple-100 rounded-lg text-sm text-purple-700">Loading full candidate details...</div>}

                    {/* Identity */}
                    <div>
                        <SectionTitle title="Identity" />
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Full Name <span className="text-red-500">*</span></label>
                                    <input type="text" value={form.full_name} onChange={e => upd('full_name', e.target.value)} onBlur={() => blurValidate('full_name')} placeholder="e.g. Olivia Chen" className={errors.full_name ? IC_ERR : IC} />
                                    {errors.full_name && <p className="text-xs text-red-500 mt-0.5">{errors.full_name}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Email Address <span className="text-red-500">*</span></label>
                                    <input type="email" value={form.primary_email} onChange={e => upd('primary_email', e.target.value)} onBlur={() => blurValidate('primary_email')} placeholder="e.g. olivia@gmail.com" className={errors.primary_email ? IC_ERR : IC} />
                                    {errors.primary_email && <p className="text-xs text-red-500 mt-0.5">{errors.primary_email}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Phone</label>
                                <input type="tel" value={form.phone || ''} onChange={e => upd('phone', e.target.value)} onBlur={() => blurValidate('phone')} placeholder="+91 98765 43210" className={errors.phone ? IC_ERR : IC} />
                                {errors.phone && <p className="text-xs text-red-500 mt-0.5">{errors.phone}</p>}
                            </div>
                            <div>
                                <label className={LC}>Secondary Emails</label>
                                <div className="flex gap-2">
                                    <input
                                        type="email"
                                        value={secondaryEmailInput}
                                        onChange={e => {
                                            setSecondaryEmailInput(e.target.value);
                                            setErrors((p) => ({ ...p, secondary_email_input: '' }));
                                        }}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                addSecondaryEmail();
                                            }
                                        }}
                                        onBlur={() => blurValidate('secondary_email_input')}
                                        placeholder="e.g. altmail@gmail.com  (press Enter)"
                                        className={errors.secondary_email_input ? IC_ERR : IC}
                                    />
                                    <button type="button" onClick={addSecondaryEmail} className="px-3 py-2 bg-gray-600 text-white text-sm rounded-lg hover:bg-gray-700 transition shrink-0">Add</button>
                                </div>
                                {(errors.secondary_email_input || errors.secondary_emails) && (
                                    <p className="text-xs text-red-500 mt-0.5">{errors.secondary_email_input || errors.secondary_emails}</p>
                                )}
                                {(form.secondary_emails?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {form.secondary_emails!.map((email) => (
                                            <span key={email} className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-700 border border-gray-200 rounded-full text-xs font-medium">
                                                {email}
                                                <button type="button" onClick={() => upd('secondary_emails', form.secondary_emails?.filter(x => x !== email))}>
                                                    <X className="w-3 h-3" />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Professional */}
                    <div>
                        <SectionTitle title="Professional Details" />
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Title</label>
                                    <input type="text" value={form.current_title || ''} onChange={e => upd('current_title', e.target.value)} placeholder="e.g. Software Engineer" className={errors.current_title ? IC_ERR : IC} />
                                    {errors.current_title && <p className="text-xs text-red-500 mt-0.5">{errors.current_title}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Current Company</label>
                                    <input type="text" value={form.current_company || ''} onChange={e => upd('current_company', e.target.value)} placeholder="e.g. Google" className={errors.current_company ? IC_ERR : IC} />
                                    {errors.current_company && <p className="text-xs text-red-500 mt-0.5">{errors.current_company}</p>}
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Designation</label>
                                    <input type="text" value={form.current_designation || ''} onChange={e => upd('current_designation', e.target.value)} placeholder="e.g. Senior Engineer" className={errors.current_designation ? IC_ERR : IC} />
                                    {errors.current_designation && <p className="text-xs text-red-500 mt-0.5">{errors.current_designation}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Applying For</label>
                                    <input type="text" value={form.designation_applied_for || ''} onChange={e => upd('designation_applied_for', e.target.value)} placeholder="e.g. Backend Lead" className={errors.designation_applied_for ? IC_ERR : IC} />
                                    {errors.designation_applied_for && <p className="text-xs text-red-500 mt-0.5">{errors.designation_applied_for}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Industry designation</label>
                                <input type="text" value={form.industry_designation || ''} onChange={e => upd('industry_designation', e.target.value)} placeholder="e.g. Senior Software Engineer" className={errors.industry_designation ? IC_ERR : IC} />
                                {errors.industry_designation && <p className="text-xs text-red-500 mt-0.5">{errors.industry_designation}</p>}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Location</label>
                                    <input type="text" value={form.current_location || ''} onChange={e => upd('current_location', e.target.value)} placeholder="e.g. Mumbai, India" className={errors.current_location ? IC_ERR : IC} />
                                    {errors.current_location && <p className="text-xs text-red-500 mt-0.5">{errors.current_location}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Preferred Location</label>
                                    <input type="text" value={form.preferred_location || ''} onChange={e => upd('preferred_location', e.target.value)} placeholder="e.g. Bangalore" className={errors.preferred_location ? IC_ERR : IC} />
                                    {errors.preferred_location && <p className="text-xs text-red-500 mt-0.5">{errors.preferred_location}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Years of Experience</label>
                                <input type="number" min={0} step={0.5} value={form.years_of_experience ?? ''} onChange={e => upd('years_of_experience', e.target.value ? Number(e.target.value) : undefined)} onBlur={() => blurValidate('years_of_experience')} placeholder="e.g. 3.5" className={errors.years_of_experience ? IC_ERR : IC} />
                                {errors.years_of_experience && <p className="text-xs text-red-500 mt-0.5">{errors.years_of_experience}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Documents */}
                    <div>
                        <SectionTitle title="Documents" />
                        <div className="grid grid-cols-1 gap-4 max-w-md">
                            <CandidateDocumentSlot
                                label={
                                    <>
                                        <Upload className="w-3.5 h-3.5 text-purple-600" aria-hidden />
                                        Offer letter
                                    </>
                                }
                                file={offerLetterFile}
                                onFileChange={(f) => {
                                    setOfferLetterFile(f);
                                    if (f) setStripExistingOfferLetter(false);
                                    if (!f) setOfferLetterInputKey((k) => k + 1);
                                    setErrors((p) => ({ ...p, offer_letter: '' }));
                                }}
                                savedUrl={detailDocUrls.offer_letter ?? initialData?.offer_letter}
                                stripSaved={stripExistingOfferLetter}
                                onStripSaved={() => setStripExistingOfferLetter(true)}
                                error={errors.offer_letter}
                                inputKey={offerLetterInputKey}
                            />
                        </div>
                        {initialData && (
                            <p className="text-[11px] text-gray-500 mt-3">
                                Uploading a file replaces the existing document on save. Remove clears your selection or
                                marks a saved file for deletion when you save.
                            </p>
                        )}
                    </div>

                    {/* Compensation */}
                    <div>
                        <SectionTitle title="Compensation" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                                <label className={LC}>Current CTC (Annual)</label>
                                <input type="number" min={0} value={form.current_ctc ?? ''} onChange={e => upd('current_ctc', e.target.value ? Number(e.target.value) : undefined)} onBlur={() => blurValidate('current_ctc')} placeholder="e.g. 800000" className={errors.current_ctc ? IC_ERR : IC} />
                                {errors.current_ctc && <p className="text-xs text-red-500 mt-0.5">{errors.current_ctc}</p>}
                            </div>
                            <div>
                                <label className={LC}>Expected CTC (Annual)</label>
                                <input type="number" min={0} value={form.expected_ctc ?? ''} onChange={e => upd('expected_ctc', e.target.value ? Number(e.target.value) : undefined)} onBlur={() => blurValidate('expected_ctc')} placeholder="e.g. 1000000" className={errors.expected_ctc ? IC_ERR : IC} />
                                {errors.expected_ctc && <p className="text-xs text-red-500 mt-0.5">{errors.expected_ctc}</p>}
                            </div>
                            <div>
                                <label className={LC}>Notice Period</label>
                                <input type="text" value={form.notice_period || ''} onChange={e => upd('notice_period', e.target.value)} placeholder="e.g. 30 Days" className={errors.notice_period ? IC_ERR : IC} />
                                {errors.notice_period && <p className="text-xs text-red-500 mt-0.5">{errors.notice_period}</p>}
                            </div>
                            <div>
                                <label className={LC}>Expected joining</label>
                                <input
                                    type="date"
                                    value={form.expected_joining ? String(form.expected_joining).slice(0, 10) : ''}
                                    onChange={(e) => upd('expected_joining', e.target.value ? e.target.value : undefined)}
                                    onBlur={() => blurValidate('expected_joining')}
                                    className={errors.expected_joining ? IC_ERR : IC}
                                />
                                {errors.expected_joining && <p className="text-xs text-red-500 mt-0.5">{errors.expected_joining}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Online Profiles */}
                    <div>
                        <SectionTitle title="Online Profiles" />
                        <div className="space-y-3">
                            <div>
                                <label className={LC}>LinkedIn URL</label>
                                <input type="url" value={form.linkedin_url || ''} onChange={e => upd('linkedin_url', e.target.value)} onBlur={() => blurValidate('linkedin_url')} placeholder="https://linkedin.com/in/..." className={errors.linkedin_url ? IC_ERR : IC} />
                                {errors.linkedin_url && <p className="text-xs text-red-500 mt-0.5">{errors.linkedin_url}</p>}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>GitHub URL</label>
                                    <input type="url" value={form.github_url || ''} onChange={e => upd('github_url', e.target.value)} onBlur={() => blurValidate('github_url')} placeholder="https://github.com/..." className={errors.github_url ? IC_ERR : IC} />
                                    {errors.github_url && <p className="text-xs text-red-500 mt-0.5">{errors.github_url}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Portfolio URL</label>
                                    <input type="url" value={form.portfolio_url || ''} onChange={e => upd('portfolio_url', e.target.value)} onBlur={() => blurValidate('portfolio_url')} placeholder="https://portfolio.com" className={errors.portfolio_url ? IC_ERR : IC} />
                                    {errors.portfolio_url && <p className="text-xs text-red-500 mt-0.5">{errors.portfolio_url}</p>}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Status & Source */}
                    <div>
                        <SectionTitle title="Status & Source" />
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={LC}>Status</label>
                                <select value={form.status} onChange={e => upd('status', e.target.value)} className={errors.status ? IC_ERR : IC}>
                                    {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                                {errors.status && <p className="text-xs text-red-500 mt-0.5">{errors.status}</p>}
                            </div>
                            <div>
                                <label className={LC}>Source</label>
                                <select value={form.source} onChange={e => upd('source', e.target.value)} className={errors.source ? IC_ERR : IC}>
                                    {SOURCE_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                                {errors.source && <p className="text-xs text-red-500 mt-0.5">{errors.source}</p>}
                            </div>
                        </div>
                    </div>

                    {/* Skills & Tags */}
                    <div>
                        <SectionTitle title="Skills & Tags" />
                        <div className="space-y-3">
                            <div>
                                <label className={LC}>Skills</label>
                                <div className="flex gap-2">
                                    <input type="text" value={skillInput} onChange={e => setSkillInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} placeholder="e.g. Python  (press Enter)" className={IC} />
                                    <button type="button" onClick={addSkill} className="px-3 py-2 bg-purple-600 text-white text-sm rounded-lg hover:bg-purple-700 transition shrink-0">Add</button>
                                </div>
                                {(form.skills?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {form.skills!.map(s => (
                                            <span key={s} className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-full text-xs font-medium">
                                                {s}
                                                <button type="button" onClick={() => upd('skills', form.skills?.filter(x => x !== s))}><X className="w-3 h-3" /></button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <div>
                                <label className={LC}>Tags</label>
                                <div className="flex gap-2">
                                    <input type="text" value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} placeholder="e.g. Urgent  (press Enter)" className={IC} />
                                    <button type="button" onClick={addTag} className="px-3 py-2 bg-gray-600 text-white text-sm rounded-lg hover:bg-gray-700 transition shrink-0">Add</button>
                                </div>
                                {(form.tags?.length ?? 0) > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {form.tags!.map(t => (
                                            <span key={t} className="inline-flex items-center gap-1 px-2.5 py-1 bg-gray-100 text-gray-700 border border-gray-200 rounded-full text-xs font-medium">
                                                {t}
                                                <button type="button" onClick={() => upd('tags', form.tags?.filter(x => x !== t))}><X className="w-3 h-3" /></button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Notes */}
                    <div>
                        <SectionTitle title="Notes" />
                        <textarea rows={3} value={form.notes || ''} onChange={e => upd('notes', e.target.value)} onBlur={() => blurValidate('notes')} placeholder="Recruiter notes, interview feedback..." className={(errors.notes ? IC_ERR : IC) + ' resize-none'} />
                        {errors.notes && <p className="text-xs text-red-500 mt-0.5">{errors.notes}</p>}
                    </div>
                </form>

                {/* Footer */}
                <div className="flex gap-3 px-6 py-4 border-t border-gray-100 shrink-0 bg-white rounded-b-2xl">
                    <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition">Cancel</button>
                    <button type="submit" form="add-candidate-form" disabled={submitting || loadingDetail} className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition disabled:opacity-60">
                        {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</> : loadingDetail ? <><Loader2 className="w-4 h-4 animate-spin" /> Loading...</> : (initialData ? <><FileEdit className="w-4 h-4" /> Save Changes</> : <><Plus className="w-4 h-4" /> Add Candidate</>)}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
const STATUS_FILTERS = ['All Status', 'New', 'Contacted', 'Screening', 'Shortlisted', 'Interviewing', 'Offer', 'Hired', 'Rejected'];

type CandidateTextFilters = {
    search: string;
    full_name: string;
    designation: string;
    skill: string;
    notice_period: string;
};

type CandidateRangeFilters = {
    years_exp_min: string;
    years_exp_max: string;
    current_ctc_min: string;
    current_ctc_max: string;
    expected_ctc_min: string;
    expected_ctc_max: string;
    expected_joining_from: string;
    expected_joining_to: string;
};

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
    const [candidates, setCandidates] = useState<Candidate[]>([]);
    const [isLoading, setIsLoading] = useState(true);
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
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
    const [statusFilter, setStatusFilter] = useState('All Status');
    const [selectedCandidate, setSelectedCandidate] = useState<{ candidate: Candidate; initialTab: ContactPanelTab } | null>(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState<Candidate | null>(null);
    const [editingCandidateData, setEditingCandidateData] = useState<Candidate | null>(null);
    const [inlineEditingCell, setInlineEditingCell] = useState<{ id: string; field: InlineEditableField } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<InlineCandidateDraft | null>(null);
    const [inlineSavingCellKey, setInlineSavingCellKey] = useState<string | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalCount, setTotalCount] = useState(0);
    const PAGE_SIZE = 10;
    const listAbortRef = useRef<AbortController | null>(null);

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

    const loadCandidates = useCallback(async (pageOverride?: number) => {
        listAbortRef.current?.abort();
        const ac = new AbortController();
        listAbortRef.current = ac;
        setIsLoading(true);
        const page = pageOverride ?? currentPage;
        try {
            const params = buildCandidateApiParams(textCommitted, rangeFilters, statusFilter, page);
            const response = await candidateService.getCandidates(params, { signal: ac.signal });
            let data: Candidate[] = [];
            if (Array.isArray(response)) {
                data = response;
                setTotalCount(data.length);
            } else if (
                response &&
                typeof response === 'object' &&
                'results' in response &&
                Array.isArray((response as { results: unknown }).results)
            ) {
                const paginated = response as { count?: number; results: Candidate[] };
                data = paginated.results;
                setTotalCount(paginated.count ?? data.length);
            } else {
                setTotalCount(0);
            }
            if (!ac.signal.aborted) setCandidates(data);
        } catch (err: unknown) {
            const cancelled =
                err &&
                typeof err === 'object' &&
                (('code' in err && (err as { code?: string }).code === 'ERR_CANCELED') ||
                    ('name' in err && (err as { name?: string }).name === 'CanceledError'));
            if (!cancelled) console.error('Failed to fetch candidates', err);
        } finally {
            if (!ac.signal.aborted) setIsLoading(false);
        }
    }, [textCommitted, rangeFilters, statusFilter, currentPage]);

    useEffect(() => {
        void loadCandidates();
    }, [loadCandidates]);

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
                case 'status':
                    payload.status = inlineDraft.status;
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
            }

            const updated = await candidateService.updateCandidate(candidate.id, payload);
            handleAddSuccess(updated as Candidate, true);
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

    const handleAddSuccess = (candidate: Candidate, isEdit?: boolean) => {
        if (isEdit) {
            setCandidates((prev) => prev.map((c) => (c.id === candidate.id ? { ...c, ...candidate } : c)));
        } else {
            setCurrentPage(1);
            void loadCandidates(1);
        }
    };

    const handleDelete = async () => {
        if (!showDeleteModal || !showDeleteModal.id) return;
        try {
            await candidateService.deleteCandidate(showDeleteModal.id);
            setShowDeleteModal(null);
            void loadCandidates();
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
    const TH = 'px-4 py-3 text-[11px] font-semibold text-blue-600 uppercase tracking-wider whitespace-nowrap';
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
                        <button
                            type="button"
                            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-gray-200 bg-blue-400 px-5 py-2.5 text-sm font-semibold text-gray-700 shadow-sm transition-colors hover:bg-gray-50"
                        >
                            <Upload className="h-4 w-4" />
                            Bulk Upload
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowAddModal(true)}
                            className="inline-flex shrink-0 items-center gap-2 px-5 py-2.5 bg-[#7C3AED] hover:bg-purple-700 text-white text-sm font-semibold rounded-xl shadow-sm shadow-purple-200 transition-colors"
                        >
                            <Plus className="h-4 w-4" />
                            Add Candidate
                        </button>
                    </div>
                </div>

                {/* Card + contact drawer: same top, same height (flex stretch) */}
                <div className="flex min-h-0 flex-1 items-stretch gap-0 transition-[gap] duration-300">
                {/* ── Table Card — flex-1; square inner corner when drawer open for flush join ── */}
                <div
                    className={cn(
                        'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border border-gray-100 bg-white shadow-sm',
                        selectedCandidate ? 'rounded-l-2xl rounded-r-none border-r-0' : 'rounded-2xl'
                    )}
                >

                    {/* Toolbar */}
                    <div className="shrink-0 border-b border-gray-100 px-4 py-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <div className="relative min-w-0 flex-1 basis-[min(100%,12rem)] max-w-md">
                                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                                <input
                                    type="text"
                                    placeholder="Search name, email, company, skills…"
                                    className="h-8 w-full rounded-lg border border-gray-200 bg-gray-50 pl-8 pr-3 text-[12px] text-gray-900 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-400"
                                    value={textDraft.search}
                                    onChange={(e) => setTextDraft((d) => ({ ...d, search: e.target.value }))}
                                />
                            </div>
                            <div className="relative shrink-0">
                                <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-gray-400" />
                                <select
                                    className="h-8 cursor-pointer appearance-none rounded-lg border border-gray-200 bg-white pl-7 pr-6 text-[12px] font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-purple-400"
                                    value={statusFilter}
                                    onChange={(e) => {
                                        setStatusFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                >
                                    {STATUS_FILTERS.map((s) => (
                                        <option key={s}>{s}</option>
                                    ))}
                                </select>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowAdvancedFilters((v) => !v)}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-[12px] font-medium text-gray-600 hover:bg-gray-50"
                            >
                                {showAdvancedFilters ? (
                                    <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                )}
                                Filters
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleExportCsv()}
                                className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-medium text-gray-600 transition-colors hover:bg-gray-50"
                            >
                                <Download className="h-3.5 w-3.5" />
                                Export
                            </button>
                        </div>
                        {showAdvancedFilters ? (
                            <div className="mt-3 grid gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
                                <AutosuggestFilterInput
                                    field="full_name"
                                    label="Full name"
                                    placeholder="Name contains…"
                                    value={textDraft.full_name}
                                    onChange={(v) => setTextDraft((d) => ({ ...d, full_name: v }))}
                                />
                                <AutosuggestFilterInput
                                    field="designation"
                                    label="Designation / title"
                                    placeholder="Role or title…"
                                    value={textDraft.designation}
                                    onChange={(v) => setTextDraft((d) => ({ ...d, designation: v }))}
                                />
                                <AutosuggestFilterInput
                                    field="skill"
                                    label="Skill"
                                    placeholder="Skill contains…"
                                    value={textDraft.skill}
                                    onChange={(v) => setTextDraft((d) => ({ ...d, skill: v }))}
                                />
                                <AutosuggestFilterInput
                                    field="notice_period"
                                    label="Notice period"
                                    placeholder="Notice…"
                                    value={textDraft.notice_period}
                                    onChange={(v) => setTextDraft((d) => ({ ...d, notice_period: v }))}
                                />
                                <div>
                                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Years of experience</span>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Min"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.years_exp_min}
                                            onChange={(e) => updateRange({ years_exp_min: e.target.value })}
                                        />
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Max"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.years_exp_max}
                                            onChange={(e) => updateRange({ years_exp_max: e.target.value })}
                                        />
                                    </div>
                                </div>
                                <div>
                                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Current CTC</span>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Min"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.current_ctc_min}
                                            onChange={(e) => updateRange({ current_ctc_min: e.target.value })}
                                        />
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Max"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.current_ctc_max}
                                            onChange={(e) => updateRange({ current_ctc_max: e.target.value })}
                                        />
                                    </div>
                                </div>
                                <div>
                                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Expected CTC</span>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Min"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.expected_ctc_min}
                                            onChange={(e) => updateRange({ expected_ctc_min: e.target.value })}
                                        />
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="Max"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.expected_ctc_max}
                                            onChange={(e) => updateRange({ expected_ctc_max: e.target.value })}
                                        />
                                    </div>
                                </div>
                                <div>
                                    <span className="mb-1 block text-[11px] font-semibold text-gray-500">Expected joining</span>
                                    <div className="flex gap-2">
                                        <input
                                            type="date"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.expected_joining_from}
                                            onChange={(e) => updateRange({ expected_joining_from: e.target.value })}
                                        />
                                        <input
                                            type="date"
                                            className="h-8 w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 text-[12px] focus:outline-none focus:ring-2 focus:ring-purple-400"
                                            value={rangeFilters.expected_joining_to}
                                            onChange={(e) => updateRange({ expected_joining_to: e.target.value })}
                                        />
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </div>

                    {/* Table — fills remaining card height (same vertical band as contact panel) */}
                    <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                        <table className="w-full text-sm text-left table-auto min-w-[2200px]">
                            <thead className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                                <tr className="border-b border-gray-100">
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
                                        className={`${TH} text-right min-w-[140px] pr-3 sticky top-0 right-0 z-30 border-l border-gray-200 bg-gray-50 shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.12)]`}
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
                                                <button onClick={() => setShowAddModal(true)} className="mt-2 px-4 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition">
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
                                        const isAnyInlineEditing =
                                            inlineEditingCell?.id === String(candidate.id);
                                        const isRowSelected =
                                            !!selectedCandidate &&
                                            (candidate.id != null && selectedCandidate.candidate.id != null
                                                ? String(selectedCandidate.candidate.id) === String(candidate.id)
                                                : selectedCandidate.candidate.primary_email === candidate.primary_email);

                                        return (
                                            <tr
                                                key={rowKey}
                                                className={cn(
                                                    'group cursor-pointer transition-colors',
                                                    isAnyInlineEditing
                                                        ? 'bg-purple-50/80'
                                                        : isRowSelected
                                                            ? 'bg-purple-50/70'
                                                            : 'bg-white hover:bg-purple-50/40'
                                                )}
                                                onClick={() => {
                                                    if (isAnyInlineEditing) return;
                                                    setSelectedCandidate({ candidate, initialTab: 'email' });
                                                }}
                                            >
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
                                                <td
                                                    className={cn(CP, EDITABLE_CELL)}
                                                    onDoubleClick={(e) => {
                                                        e.stopPropagation();
                                                        startInlineEdit(candidate, 'status');
                                                    }}
                                                    title="Double-click to edit this field"
                                                >
                                                    {isInlineEditingCell(candidate, 'status') && inlineDraft ? (
                                                        <div className="min-w-0 max-w-full space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                                            <select
                                                                value={inlineDraft.status}
                                                                onChange={(e) => updateInlineDraft('status', e.target.value)}
                                                                onKeyDown={(e) => void handleInlineKeyDown(e, candidate)}
                                                                onClick={(e) => e.stopPropagation()}
                                                                className={INLINE_SELECT}
                                                            >
                                                                {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                                            </select>
                                                            {renderInlineEditControls(candidate, 'status')}
                                                        </div>
                                                    ) : (
                                                        <StatusBadge status={candidate.status} />
                                                    )}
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
                                                    className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px] truncate')}
                                                    onDoubleClick={(e) => {
                                                        e.stopPropagation();
                                                        startInlineEdit(candidate, 'industry_designation');
                                                    }}
                                                    title="Double-click to edit this field"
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
                                                        candidate.industry_designation || <span className="text-gray-300">—</span>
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
                                                                placeholder="Phone"
                                                            />
                                                            {renderInlineEditControls(candidate, 'phone')}
                                                        </div>
                                                    ) : (
                                                        candidate.phone || <span className="text-gray-300">—</span>
                                                    )}
                                                </td>
                                                {/* Current Title */}
                                                <td
                                                    className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px] truncate')}
                                                    onDoubleClick={(e) => {
                                                        e.stopPropagation();
                                                        startInlineEdit(candidate, 'current_title');
                                                    }}
                                                    title="Double-click to edit this field"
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
                                                        candidate.current_title || <span className="text-gray-300">—</span>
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
                                                    className={cn(CP, EDITABLE_CELL, 'text-[12px] text-gray-600 max-w-[140px] truncate')}
                                                    onDoubleClick={(e) => {
                                                        e.stopPropagation();
                                                        startInlineEdit(candidate, 'current_company');
                                                    }}
                                                    title="Double-click to edit this field"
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
                                                        candidate.current_company || <span className="text-gray-300">—</span>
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
                                                <td className={`${CP} text-[11px] text-gray-600 max-w-[100px] truncate`} onClick={(e) => e.stopPropagation()} title={candidate.notice_period || undefined}>
                                                    {candidate.notice_period || <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Current CTC */}
                                                <td className={`${CP} text-[11px] text-gray-600 tabular-nums`} onClick={(e) => e.stopPropagation()}>
                                                    {formatTableCtc(candidate.current_ctc)}
                                                </td>
                                                {/* Expected CTC */}
                                                <td className={`${CP} text-[11px] text-gray-600 tabular-nums`} onClick={(e) => e.stopPropagation()}>
                                                    {formatTableCtc(candidate.expected_ctc)}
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
                                                    <TableDocumentOpenButton url={candidate.resume} title="Open resume">
                                                        <FileText className="h-4 w-4" aria-hidden />
                                                    </TableDocumentOpenButton>
                                                </td>
                                                {/* Offer letter */}
                                                <td className={`${CP} text-center`} onClick={(e) => e.stopPropagation()}>
                                                    <TableDocumentOpenButton url={candidate.offer_letter} title="Open offer letter">
                                                        <ScrollText className="h-4 w-4" aria-hidden />
                                                    </TableDocumentOpenButton>
                                                </td>
                                                {/* Actions — sticky right so column stays visible when contact panel is open */}
                                                <td
                                                    className={cn(
                                                        'pr-3 pl-2 py-3.5 whitespace-nowrap sticky right-0 z-20 border-l border-gray-100 shadow-[-8px_0_18px_-8px_rgba(0,0,0,0.1)]',
                                                        isAnyInlineEditing
                                                            ? 'bg-purple-50/90'
                                                            : isRowSelected
                                                                ? 'bg-purple-50/85'
                                                                : 'bg-white group-hover:bg-purple-50/50'
                                                    )}
                                                    onClick={e => e.stopPropagation()}
                                                >
                                                    <div className="flex items-center justify-end gap-0.5">
                                                        <button onClick={() => setSelectedCandidate({ candidate, initialTab: 'email' })} title="Message" className="p-1.5 rounded-md text-purple-500 hover:bg-purple-50 transition-colors">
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
                                disabled={currentPage === 1 || isLoading}
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                className="h-7 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                            >
                                Previous
                            </button>
                            {(() => {
                                const maxBtns = 7;
                                let start = Math.max(1, currentPage - Math.floor(maxBtns / 2));
                                let end = Math.min(totalPages, start + maxBtns - 1);
                                if (end - start < maxBtns - 1) start = Math.max(1, end - maxBtns + 1);
                                const pages: number[] = [];
                                for (let p = start; p <= end; p++) pages.push(p);
                                return pages.map((page) => (
                                    <button
                                        type="button"
                                        key={page}
                                        disabled={isLoading}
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
                                disabled={currentPage === totalPages || isLoading}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                className="h-7 rounded-lg border border-gray-200 bg-white px-3 text-[12px] font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-40"
                            >
                                Next
                            </button>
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
                            setCandidates((prev) =>
                                prev.map((c) =>
                                    String(c.id) === String(updated.id) ? { ...c, ...updated } : c
                                )
                            );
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
