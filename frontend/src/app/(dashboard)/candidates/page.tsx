'use client';

import { useState, useEffect, Suspense, type ReactNode } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
    Search, Filter, Download, Eye, FileEdit, Trash2, Mail,
    Phone, X, ChevronLeft, ChevronRight, Plus, Loader2, Upload, FileText, ScrollText
} from 'lucide-react';
import { candidateService, Candidate, CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import { ContactCandidatePanel, type ContactPanelTab } from '@/modules/candidates/components/ContactCandidatePanel';
import { getApiError } from '@/lib/apiUtils';
import { cn } from '@/lib/utils';

// ─── WhatsApp SVG Icon ───────────────────────────────────────────────────────
const WhatsAppIcon = ({ className }: { className?: string }) => (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
);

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

function SectionTitle({ title }: { title: string }) {
    return <h3 className="text-xs font-bold text-purple-700 uppercase tracking-wider mb-3 pb-1 border-b border-purple-100">{title}</h3>;
}

function AddCandidateModal({ onClose, onSuccess, initialData }: { onClose: () => void; onSuccess: (c: Candidate, isEdit?: boolean) => void; initialData?: Candidate; }) {
    const [form, setForm] = useState<CreateCandidatePayload>({
        full_name: initialData?.full_name || '', primary_email: initialData?.primary_email || '', phone: initialData?.phone || '',
        current_location: initialData?.current_location || '', preferred_location: '',
        current_title: initialData?.current_title || '', current_company: initialData?.current_company || '',
        current_designation: '', designation_applied_for: initialData?.job_applied_for || '',
        years_of_experience: initialData?.years_of_experience || undefined,
        current_ctc: undefined, expected_ctc: undefined, notice_period: '',
        linkedin_url: initialData?.linkedin_profile || '', github_url: '', portfolio_url: '',
        status: initialData?.status || 'new', source: initialData?.source || 'manual',
        skills: [], tags: [], notes: '',
    });
    const [skillInput, setSkillInput] = useState('');
    const [tagInput, setTagInput] = useState('');
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [offerLetterFile, setOfferLetterFile] = useState<File | null>(null);
    const [stripExistingResume, setStripExistingResume] = useState(false);
    const [stripExistingOfferLetter, setStripExistingOfferLetter] = useState(false);
    const [resumeInputKey, setResumeInputKey] = useState(0);
    const [offerLetterInputKey, setOfferLetterInputKey] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [detailDocUrls, setDetailDocUrls] = useState<{ resume?: string | null; offer_letter?: string | null }>({});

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

    const addSkill = () => {
        const v = skillInput.trim();
        if (v && !form.skills?.includes(v)) { upd('skills', [...(form.skills || []), v]); setSkillInput(''); }
    };
    const addTag = () => {
        const v = tagInput.trim();
        if (v && !form.tags?.includes(v)) { upd('tags', [...(form.tags || []), v]); setTagInput(''); }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs: Record<string, string> = {};
        if (!form.full_name.trim()) errs.full_name = 'Required';
        if (!form.primary_email.trim()) errs.primary_email = 'Required';
        if (Object.keys(errs).length) { setErrors(errs); return; }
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
            if (data && typeof data === 'object') {
                const obj = data as Record<string, unknown>;
                const apiErrs: Record<string, string> = {};
                if (obj.error && typeof obj.error === 'object') {
                    const msg = (obj.error as Record<string, unknown>).message;
                    if (typeof msg === 'string') apiErrs.general = msg;
                }
                Object.entries(obj).forEach(([k, v]) => {
                    if (k === 'error') return;
                    apiErrs[k] = Array.isArray(v) ? String(v[0]) : String(v);
                });
                if (Object.keys(apiErrs).length === 0) apiErrs.general = getApiError(err);
                setErrors(apiErrs);
            } else {
                setErrors({ general: getApiError(err) || 'Failed to save candidate.' });
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>

                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
                    <div>
                        <h2 className="text-lg font-bold text-gray-900">{initialData ? 'Edit Candidate' : 'Add New Candidate'}</h2>
                        <p className="text-sm text-gray-400">{initialData ? 'Update the candidate profile details' : 'Fill in the details to create a candidate profile'}</p>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-6 flex-1">
                    {errors.general && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{errors.general}</div>}

                    {/* Identity */}
                    <div>
                        <SectionTitle title="Identity" />
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Full Name <span className="text-red-500">*</span></label>
                                    <input type="text" value={form.full_name} onChange={e => upd('full_name', e.target.value)} placeholder="e.g. Olivia Chen" className={errors.full_name ? IC_ERR : IC} />
                                    {errors.full_name && <p className="text-xs text-red-500 mt-0.5">{errors.full_name}</p>}
                                </div>
                                <div>
                                    <label className={LC}>Email Address <span className="text-red-500">*</span></label>
                                    <input type="email" value={form.primary_email} onChange={e => upd('primary_email', e.target.value)} placeholder="e.g. olivia@gmail.com" className={errors.primary_email ? IC_ERR : IC} />
                                    {errors.primary_email && <p className="text-xs text-red-500 mt-0.5">{errors.primary_email}</p>}
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Phone</label>
                                <input type="tel" value={form.phone || ''} onChange={e => upd('phone', e.target.value)} placeholder="+91 98765 43210" className={IC} />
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
                                    <input type="text" value={form.current_title || ''} onChange={e => upd('current_title', e.target.value)} placeholder="e.g. Software Engineer" className={IC} />
                                </div>
                                <div>
                                    <label className={LC}>Current Company</label>
                                    <input type="text" value={form.current_company || ''} onChange={e => upd('current_company', e.target.value)} placeholder="e.g. Google" className={IC} />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Designation</label>
                                    <input type="text" value={form.current_designation || ''} onChange={e => upd('current_designation', e.target.value)} placeholder="e.g. Senior Engineer" className={IC} />
                                </div>
                                <div>
                                    <label className={LC}>Applying For</label>
                                    <input type="text" value={form.designation_applied_for || ''} onChange={e => upd('designation_applied_for', e.target.value)} placeholder="e.g. Backend Lead" className={IC} />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>Current Location</label>
                                    <input type="text" value={form.current_location || ''} onChange={e => upd('current_location', e.target.value)} placeholder="e.g. Mumbai, India" className={IC} />
                                </div>
                                <div>
                                    <label className={LC}>Preferred Location</label>
                                    <input type="text" value={form.preferred_location || ''} onChange={e => upd('preferred_location', e.target.value)} placeholder="e.g. Bangalore" className={IC} />
                                </div>
                            </div>
                            <div>
                                <label className={LC}>Years of Experience</label>
                                <input type="number" min={0} step={0.5} value={form.years_of_experience ?? ''} onChange={e => upd('years_of_experience', e.target.value ? Number(e.target.value) : undefined)} placeholder="e.g. 3.5" className={IC} />
                            </div>
                        </div>
                    </div>

                    {/* Documents */}
                    <div>
                        <SectionTitle title="Documents" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <CandidateDocumentSlot
                                label={
                                    <>
                                        <Upload className="w-3.5 h-3.5 text-purple-600" aria-hidden />
                                        Resume
                                    </>
                                }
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
                                error={errors.resume}
                                inputKey={resumeInputKey}
                            />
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
                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className={LC}>Current CTC (Annual)</label>
                                <input type="number" min={0} value={form.current_ctc ?? ''} onChange={e => upd('current_ctc', e.target.value ? Number(e.target.value) : undefined)} placeholder="e.g. 800000" className={IC} />
                            </div>
                            <div>
                                <label className={LC}>Expected CTC (Annual)</label>
                                <input type="number" min={0} value={form.expected_ctc ?? ''} onChange={e => upd('expected_ctc', e.target.value ? Number(e.target.value) : undefined)} placeholder="e.g. 1000000" className={IC} />
                            </div>
                            <div>
                                <label className={LC}>Notice Period</label>
                                <input type="text" value={form.notice_period || ''} onChange={e => upd('notice_period', e.target.value)} placeholder="e.g. 30 Days" className={IC} />
                            </div>
                        </div>
                    </div>

                    {/* Online Profiles */}
                    <div>
                        <SectionTitle title="Online Profiles" />
                        <div className="space-y-3">
                            <div>
                                <label className={LC}>LinkedIn URL</label>
                                <input type="url" value={form.linkedin_url || ''} onChange={e => upd('linkedin_url', e.target.value)} placeholder="https://linkedin.com/in/..." className={IC} />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={LC}>GitHub URL</label>
                                    <input type="url" value={form.github_url || ''} onChange={e => upd('github_url', e.target.value)} placeholder="https://github.com/..." className={IC} />
                                </div>
                                <div>
                                    <label className={LC}>Portfolio URL</label>
                                    <input type="url" value={form.portfolio_url || ''} onChange={e => upd('portfolio_url', e.target.value)} placeholder="https://portfolio.com" className={IC} />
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
                                <select value={form.status} onChange={e => upd('status', e.target.value)} className={IC}>
                                    {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className={LC}>Source</label>
                                <select value={form.source} onChange={e => upd('source', e.target.value)} className={IC}>
                                    {SOURCE_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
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
                        <textarea rows={3} value={form.notes || ''} onChange={e => upd('notes', e.target.value)} placeholder="Recruiter notes, interview feedback..." className={IC + ' resize-none'} />
                    </div>
                </form>

                {/* Footer */}
                <div className="flex gap-3 px-6 py-4 border-t border-gray-100 shrink-0 bg-white rounded-b-2xl">
                    <button type="button" onClick={onClose} className="flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition">Cancel</button>
                    <button type="button" disabled={submitting} onClick={handleSubmit as any} className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition disabled:opacity-60">
                        {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</> : (initialData ? <><FileEdit className="w-4 h-4" /> Save Changes</> : <><Plus className="w-4 h-4" /> Add Candidate</>)}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
const STATUS_FILTERS = ['All Status', 'New', 'Contacted', 'Screening', 'Shortlisted', 'Interviewing', 'Offer', 'Hired', 'Rejected'];

function CandidatesPageInner() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const [candidates, setCandidates] = useState<Candidate[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('All Status');
    const [selectedCandidate, setSelectedCandidate] = useState<{ candidate: Candidate; initialTab: ContactPanelTab } | null>(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState<Candidate | null>(null);
    const [editingCandidateData, setEditingCandidateData] = useState<Candidate | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [totalCount, setTotalCount] = useState(0);
    const PAGE_SIZE = 10;

    useEffect(() => { fetchCandidates(); }, []);

    /** Open edit modal when returning from contact page with ?edit=id */
    useEffect(() => {
        const edit = searchParams.get('edit');
        if (!edit || candidates.length === 0) return;
        const c = candidates.find((x) => String(x.id) === String(edit));
        if (c) {
            setEditingCandidateData(c);
            setShowAddModal(true);
        }
        router.replace('/candidates', { scroll: false });
    }, [searchParams, candidates, router]);

    const fetchCandidates = async () => {
        setIsLoading(true);
        try {
            const response = await candidateService.getCandidates();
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
            setCandidates(data);
        } catch (err) {
            console.error('Failed to fetch candidates', err);
        } finally {
            setIsLoading(false);
        }
    };

    const handleAddSuccess = (candidate: Candidate, isEdit?: boolean) => {
        if (isEdit) {
             setCandidates(prev => prev.map(c => c.id === candidate.id ? { ...c, ...candidate } : c));
        } else {
             setCandidates(prev => [candidate, ...prev]);
             setTotalCount(c => c + 1);
        }
    };

    const handleDelete = async () => {
        if (!showDeleteModal || !showDeleteModal.id) return;
        try {
            await candidateService.deleteCandidate(showDeleteModal.id);
            setCandidates(prev => prev.filter(c => c.id !== showDeleteModal.id));
            setTotalCount(c => c - 1);
            setShowDeleteModal(null);
        } catch (err) {
            console.error("Failed to delete candidate:", err);
            alert("Failed to delete candidate. Please try again.");
        }
    };

    const filtered = candidates.filter(c => {
        const matchSearch = !searchTerm ||
            c.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            c.primary_email?.toLowerCase().includes(searchTerm.toLowerCase());
        const matchStatus = statusFilter === 'All Status' ||
            c.status?.toLowerCase() === statusFilter.toLowerCase();
        return matchSearch && matchStatus;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    const CP = 'px-4 py-3.5 whitespace-nowrap';
    const TH = 'px-4 py-3 text-[11px] font-semibold text-black uppercase tracking-wider whitespace-nowrap';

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
                    <button
                        type="button"
                        onClick={() => setShowAddModal(true)}
                        className="inline-flex shrink-0 items-center gap-2 px-5 py-2.5 bg-[#7C3AED] hover:bg-purple-700 text-white text-sm font-semibold rounded-xl shadow-sm shadow-purple-200 transition-colors"
                    >
                        <Plus className="h-4 w-4" />
                        Add Candidate
                    </button>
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
                    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-3">
                        <div className="relative min-w-0 flex-1 basis-[min(100%,12rem)] max-w-md">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                            <input
                                type="text"
                                placeholder="Search by name, email, or skills..."
                                className="w-full pl-8 pr-3 h-8 border border-gray-200 rounded-lg text-[12px] bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-400 focus:border-transparent"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                            />
                        </div>
                        <div className="relative shrink-0">
                            <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-gray-400 pointer-events-none" />
                            <select
                                className="appearance-none pl-7 pr-6 h-8 border border-gray-200 rounded-lg text-[12px] bg-white text-gray-600 font-medium focus:outline-none focus:ring-2 focus:ring-purple-400 cursor-pointer"
                                value={statusFilter}
                                onChange={e => { setStatusFilter(e.target.value); setCurrentPage(1); }}
                            >
                                {STATUS_FILTERS.map(s => <option key={s}>{s}</option>)}
                            </select>
                        </div>
                        <button
                            type="button"
                            className="ml-auto inline-flex shrink-0 items-center gap-1.5 h-8 px-3 border border-gray-200 rounded-lg text-[12px] text-gray-600 bg-white hover:bg-gray-50 transition-colors font-medium"
                        >
                            <Download className="h-3.5 w-3.5" />
                            Export
                        </button>
                    </div>

                    {/* Table — fills remaining card height (same vertical band as contact panel) */}
                    <div className="min-h-0 min-w-0 flex-1 overflow-auto">
                        <table className="w-full text-sm text-left table-auto min-w-[1180px]">
                            <thead className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                                <tr className="border-b border-gray-100">
                                    <th className={`${TH} min-w-[180px]`}>Full Name</th>
                                    <th className={`${TH} min-w-[100px]`}>Status</th>
                                    <th className={`${TH} min-w-[120px]`}>Job Applied For</th>
                                    <th className={`${TH} min-w-[100px]`}>Phone</th>
                                    <th className={`${TH} min-w-[120px]`}>Current Title</th>
                                    <th className={`${TH} min-w-[120px]`}>Company</th>
                                    <th className={`${TH} min-w-[100px]`}>Location</th>
                                    <th className={`${TH} min-w-[70px]`}>Source</th>
                                    <th className={`${TH} min-w-[70px]`}>Yrs Exp</th>
                                    <th className={`${TH} min-w-[100px]`}>Date Applied</th>
                                    <th className={`${TH} min-w-[56px] text-center`}>Resume</th>
                                    <th className={`${TH} min-w-[56px] text-center`}>Offer</th>
                                    <th className={`${TH} text-right min-w-[140px] pr-3`}>Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {isLoading ? (
                                    Array.from({ length: 5 }).map((_, i) => (
                                        <tr key={i}>
                                            {Array.from({ length: 13 }).map((_, j) => (
                                                <td key={j} className={CP}>
                                                    <div className="h-4 bg-gray-100 rounded-md animate-pulse" style={{ width: j === 0 ? '60%' : '40%' }} />
                                                </td>
                                            ))}
                                        </tr>
                                    ))
                                ) : paginated.length === 0 ? (
                                    <tr>
                                        <td colSpan={13} className="px-4 py-14 text-center">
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
                                    paginated.map((candidate, idx) => {
                                        const color = getAvatarColor(candidate.full_name);
                                        const initials = getInitials(candidate.full_name);
                                        const rowKey = candidate.id ?? `${candidate.primary_email}-${idx}`;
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
                                                    isRowSelected ? 'bg-purple-50/70' : 'bg-white hover:bg-purple-50/40'
                                                )}
                                                onClick={() => setSelectedCandidate({ candidate, initialTab: 'email' })}
                                            >
                                                {/* Full Name + Avatar */}
                                                <td className={CP}>
                                                    <div className="flex items-center gap-2.5">
                                                        <div className={`h-8 w-8 rounded-full flex items-center justify-center font-bold text-[12px] shrink-0 ${color.bg} ${color.text}`}>
                                                            {initials}
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <p className="font-semibold text-[#31115F] text-[13px] leading-snug group-hover:text-purple-700 transition-colors truncate max-w-[180px]">{candidate.full_name}</p>
                                                            <p className="text-[11px] text-gray-400 truncate max-w-[180px]">{candidate.primary_email}</p>
                                                        </div>
                                                    </div>
                                                </td>
                                                {/* Status */}
                                                <td className={CP}>
                                                    <StatusBadge status={candidate.status} />
                                                </td>
                                                {/* Job Applied For */}
                                                <td className={`${CP} text-[13px] text-gray-600 max-w-[140px] truncate`}>
                                                    {candidate.job_applied_for || <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Phone */}
                                                <td className={`${CP} text-[12px] text-gray-600`}>
                                                    {candidate.phone || <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Current Title */}
                                                <td className={`${CP} text-[12px] text-gray-600 max-w-[140px] truncate`}>
                                                    {candidate.current_title || <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Company */}
                                                <td className={`${CP} text-[12px] text-gray-600 max-w-[140px] truncate`}>
                                                    {candidate.current_company || <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Location */}
                                                <td className={`${CP} text-[12px] text-gray-600 max-w-[120px] truncate`}>
                                                    {candidate.current_location || <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Source */}
                                                <td className={CP}>
                                                    <span className="text-[11px] text-gray-500">
                                                        {candidate.source ? (SOURCE_LABELS[candidate.source.toLowerCase()] ?? candidate.source) : '—'}
                                                    </span>
                                                </td>
                                                {/* Years Exp */}
                                                <td className={`${CP} text-[12px] text-gray-600`}>
                                                    {candidate.years_of_experience != null ? candidate.years_of_experience : <span className="text-gray-300">—</span>}
                                                </td>
                                                {/* Date Applied */}
                                                <td className={`${CP} text-[12px] text-gray-500`}>
                                                    {candidate.date_applied
                                                        ? new Date(candidate.date_applied).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: 'numeric' })
                                                        : <span className="text-gray-300">—</span>}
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
                                                {/* Actions */}
                                                <td className="pr-3 pl-2 py-3.5 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                                                    <div className="flex items-center justify-end gap-0">
                                                        {/* Contact icons */}
                                                        <button onClick={() => setSelectedCandidate({ candidate, initialTab: 'whatsapp' })} title="WhatsApp" className="p-1.5 rounded-md text-[#25D366] hover:bg-green-50 transition-colors">
                                                            <WhatsAppIcon className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button onClick={() => setSelectedCandidate({ candidate, initialTab: 'calls' })} title="Call" className="p-1.5 rounded-md text-blue-500 hover:bg-blue-50 transition-colors">
                                                            <Phone className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button onClick={() => setSelectedCandidate({ candidate, initialTab: 'email' })} title="Email" className="p-1.5 rounded-md text-purple-500 hover:bg-purple-50 transition-colors">
                                                            <Mail className="w-3.5 h-3.5" />
                                                        </button>
                                                        {/* Divider */}
                                                        <span className="w-px h-4 bg-gray-200 mx-1 shrink-0" />
                                                        {/* CRUD icons */}
                                                        <button onClick={() => setSelectedCandidate({ candidate, initialTab: 'email' })} title="View" className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
                                                            <Eye className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button onClick={(e) => { e.stopPropagation(); setEditingCandidateData(candidate); setShowAddModal(true); }} title="Edit" className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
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
                            Showing <span className="font-semibold text-gray-700">{filtered.length}</span> of{' '}
                            <span className="font-semibold text-gray-700">{totalCount || filtered.length}</span> candidates
                        </p>
                        <div className="flex items-center gap-1">
                            <button
                                disabled={currentPage === 1}
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                className="px-3 h-7 text-[12px] font-semibold text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 transition-colors"
                            >
                                Previous
                            </button>
                            {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => i + 1).map(page => (
                                <button
                                    key={page}
                                    onClick={() => setCurrentPage(page)}
                                    className={`w-7 h-7 flex items-center justify-center rounded-lg text-[12px] font-bold transition-colors ${page === currentPage ? 'bg-[#7C3AED] text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}
                                >
                                    {page}
                                </button>
                            ))}
                            <button
                                disabled={currentPage === totalPages}
                                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                className="px-3 h-7 text-[12px] font-semibold text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 transition-colors"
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
                            setEditingCandidateData(selectedCandidate.candidate);
                            setShowAddModal(true);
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
