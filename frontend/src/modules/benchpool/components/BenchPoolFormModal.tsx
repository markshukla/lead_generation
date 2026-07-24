'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Loader2, Upload, Eye, Trash2, FileText } from 'lucide-react';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import type { BenchPoolCandidate, BenchPoolWritablePayload } from '@/modules/benchpool/services/benchpoolService';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import { CANDIDATE_STATUS_OPTIONS } from '@/modules/candidates/candidateStatus';
import {
    isValidEmail,
    PHONE_EXAMPLE_PLACEHOLDER,
    validateCandidateForm,
    validateCandidateFormField,
    type CandidateFormFieldKey,
} from '@/modules/candidates/validation/candidateValidation';
import { extractValidationFieldErrors, getApiError } from '@/lib/apiUtils';
import { openDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';
import { resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import { SOURCE_OPTIONS } from '@/modules/benchpool/utils/formatters';
import { cn } from '@/lib/utils';

const IC = 'w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500';
const IC_ERR = 'w-full rounded-lg border border-red-400 bg-gray-50 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-400';
const LC = 'mb-1 block text-xs font-semibold text-gray-600';
const RESUME_ACCEPT = '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

type FormState = {
    full_name: string;
    primary_email: string;
    phone: string;
    current_location: string;
    preferred_location: string;
    current_title: string;
    current_company: string;
    current_designation: string;
    designation_applied_for: string;
    industry_designation: string;
    linkedin_url: string;
    github_url: string;
    portfolio_url: string;
    status: string;
    source: string;
    skills: string;
    tags: string;
    notice_period: string;
    current_ctc: string;
    expected_ctc: string;
    expected_joining: string;
    years_of_experience: string;
};

function emptyForm(): FormState {
    return {
        full_name: '',
        primary_email: '',
        phone: '',
        current_location: '',
        preferred_location: '',
        current_title: '',
        current_company: '',
        current_designation: '',
        designation_applied_for: '',
        industry_designation: '',
        linkedin_url: '',
        github_url: '',
        portfolio_url: '',
        status: 'new',
        source: 'manual',
        skills: '',
        tags: '',
        notice_period: '',
        current_ctc: '',
        expected_ctc: '',
        expected_joining: '',
        years_of_experience: '',
    };
}

function formFromCandidate(c: BenchPoolCandidate): FormState {
    return {
        full_name: c.full_name || '',
        primary_email: c.primary_email || '',
        phone: c.phone || '',
        current_location: c.current_location || '',
        preferred_location: c.preferred_location || '',
        current_title: c.current_title || '',
        current_company: c.current_company || '',
        current_designation: c.current_designation || '',
        designation_applied_for: c.designation_applied_for || '',
        industry_designation: c.industry_designation || '',
        linkedin_url: c.linkedin_url || '',
        github_url: c.github_url || '',
        portfolio_url: c.portfolio_url || '',
        status: c.status || 'new',
        source: c.source || 'manual',
        skills: (c.skills ?? []).join(', '),
        tags: (c.tags ?? []).join(', '),
        notice_period: c.notice_period || '',
        current_ctc: c.current_ctc != null ? String(c.current_ctc) : '',
        expected_ctc: c.expected_ctc != null ? String(c.expected_ctc) : '',
        expected_joining: c.expected_joining ? String(c.expected_joining).slice(0, 10) : '',
        years_of_experience: c.years_of_experience != null ? String(c.years_of_experience) : '',
    };
}

function parseList(raw: string): string[] {
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

function buildPayload(form: FormState): BenchPoolWritablePayload {
    const payload: BenchPoolWritablePayload = {
        full_name: form.full_name.trim(),
        primary_email: form.primary_email.trim(),
        phone: form.phone.trim() || undefined,
        current_location: form.current_location.trim() || undefined,
        preferred_location: form.preferred_location.trim() || undefined,
        current_title: form.current_title.trim() || undefined,
        current_company: form.current_company.trim() || undefined,
        current_designation: form.current_designation.trim() || undefined,
        designation_applied_for: form.designation_applied_for.trim() || undefined,
        industry_designation: form.industry_designation.trim() || undefined,
        linkedin_url: form.linkedin_url.trim() || undefined,
        github_url: form.github_url.trim() || undefined,
        portfolio_url: form.portfolio_url.trim() || undefined,
        status: form.status,
        source: form.source,
        skills: parseList(form.skills),
        tags: parseList(form.tags),
        notice_period: form.notice_period.trim() || undefined,
        expected_joining: form.expected_joining.trim() || null,
    };
    if (form.years_of_experience.trim()) payload.years_of_experience = Number(form.years_of_experience);
    if (form.current_ctc.trim()) payload.current_ctc = Number(form.current_ctc);
    if (form.expected_ctc.trim()) payload.expected_ctc = Number(form.expected_ctc);
    return payload;
}

function ResumeUploadArea({
    file,
    savedUrl,
    stripSaved,
    onFileChange,
    onStripSaved,
    onPreview,
    error,
}: {
    file: File | null;
    savedUrl?: string | null;
    stripSaved: boolean;
    onFileChange: (f: File | null) => void;
    onStripSaved: () => void;
    onPreview: () => void;
    error?: string;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const hasSaved = Boolean(savedUrl && !stripSaved);
    const displayName = file?.name ?? (hasSaved ? savedUrl?.split('/').pop() : null);

    return (
        <div>
            <span className={LC}>Resume</span>
            <div
                className={cn(
                    'rounded-xl border-2 border-dashed p-5 text-center transition',
                    dragging ? 'border-purple-400 bg-purple-50' : 'border-gray-200 bg-gray-50/50',
                )}
                onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) onFileChange(f);
                }}
            >
                <FileText className="mx-auto h-8 w-8 text-purple-400" aria-hidden />
                <p className="mt-2 text-sm font-medium text-gray-700">
                    {displayName ?? 'Drag & drop resume here'}
                </p>
                <p className="mt-1 text-xs text-gray-500">PDF, DOCX, or TXT</p>
                <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-purple-700 ring-1 ring-purple-200 hover:bg-purple-50"
                >
                    <Upload className="h-3.5 w-3.5" aria-hidden />
                    Browse
                </button>
                <input
                    ref={inputRef}
                    type="file"
                    accept={RESUME_ACCEPT}
                    className="hidden"
                    onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
                />
            </div>
            {(file || hasSaved) && (
                <div className="mt-2 flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={onPreview}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                        Preview
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (file) onFileChange(null);
                            else onStripSaved();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        Remove
                    </button>
                </div>
            )}
            {stripSaved && savedUrl ? (
                <p className="mt-1 text-xs text-amber-600">Resume will be removed on save.</p>
            ) : null}
            {error ? <p className="mt-1 text-xs text-red-500">{error}</p> : null}
        </div>
    );
}

export function BenchPoolFormModal({
    open,
    editing,
    focusResume,
    onClose,
    onSaved,
}: {
    open: boolean;
    editing: BenchPoolCandidate | null;
    focusResume?: boolean;
    onClose: () => void;
    onSaved: (candidate: BenchPoolCandidate) => void;
}) {
    const isEdit = Boolean(editing);
    const [form, setForm] = useState<FormState>(emptyForm);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [stripResume, setStripResume] = useState(false);

    useEffect(() => {
        if (!open) return;
        setForm(editing ? formFromCandidate(editing) : emptyForm());
        setFieldErrors({});
        setSubmitError(null);
        setResumeFile(null);
        setStripResume(false);
    }, [open, editing]);

    const setField = useCallback((key: keyof FormState, value: string) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        setFieldErrors((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
        });
    }, []);

    const formPayload = useMemo(
        () => ({
            full_name: form.full_name,
            primary_email: form.primary_email,
            phone: form.phone,
            linkedin_url: form.linkedin_url,
            github_url: form.github_url,
            portfolio_url: form.portfolio_url,
            years_of_experience: form.years_of_experience ? Number(form.years_of_experience) : undefined,
            current_ctc: form.current_ctc ? Number(form.current_ctc) : undefined,
            expected_ctc: form.expected_ctc ? Number(form.expected_ctc) : undefined,
            expected_joining: form.expected_joining || undefined,
            secondary_emails: [] as string[],
        }),
        [form],
    );

    const validateField = (key: CandidateFormFieldKey) => {
        const msg = validateCandidateFormField(key, formPayload, '');
        setFieldErrors((prev) => {
            const next = { ...prev };
            if (msg) next[key] = msg;
            else delete next[key];
            return next;
        });
    };

    const handlePreview = () => {
        if (resumeFile) {
            void openDocumentInNewTab({ file: resumeFile });
            return;
        }
        if (editing?.resume && !stripResume) {
            void openDocumentInNewTab({
                file: null,
                savedHref: editing.resume,
                savedAbsoluteUrl: resolveMediaUrl(benchpoolService.resumeFileUrl(editing.id)) ?? undefined,
            });
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitError(null);
        const errors = validateCandidateForm(formPayload, '');
        if (Object.keys(errors).length > 0) {
            setFieldErrors(errors);
            return;
        }
        if (!isValidEmail(form.primary_email.trim())) {
            setFieldErrors({ primary_email: 'Enter a valid email address.' });
            return;
        }

        setSaving(true);
        try {
            const payload = buildPayload(form);
            const files = resumeFile ? { resume: resumeFile } : undefined;
            const clears = stripResume ? { clearResume: true } : undefined;
            let saved: BenchPoolCandidate;
            if (isEdit && editing) {
                saved = await benchpoolService.updateCandidate(editing.id, payload, files, clears);
            } else {
                saved = await benchpoolService.createCandidate(payload as BenchPoolWritablePayload, files);
            }
            onSaved(saved);
            onClose();
        } catch (err) {
            const fields = extractValidationFieldErrors(
                (err as { response?: { data?: unknown } })?.response?.data,
            );
            if (Object.keys(fields).length) setFieldErrors(fields);
            setSubmitError(getApiError(err) || 'Failed to save candidate.');
        } finally {
            setSaving(false);
        }
    };

    if (!open) return null;

    return (
        <ModalBackdrop onClose={onClose} className="z-[100] overflow-y-auto py-6">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="benchpool-form-title"
                className="mx-auto flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <header className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
                    <h2 id="benchpool-form-title" className="text-lg font-bold text-gray-900">
                        {isEdit ? 'Edit Candidate' : 'Add Candidate'}
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    >
                        <X className="h-5 w-5" aria-hidden />
                    </button>
                </header>

                <form onSubmit={(e) => void handleSubmit(e)} className="max-h-[calc(100vh-12rem)] overflow-y-auto px-6 py-5">
                    {submitError ? (
                        <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                            {submitError}
                        </p>
                    ) : null}

                    <div className={cn(focusResume ? 'order-last' : '', 'mb-6')}>
                        <ResumeUploadArea
                            file={resumeFile}
                            savedUrl={editing?.resume}
                            stripSaved={stripResume}
                            onFileChange={setResumeFile}
                            onStripSaved={() => setStripResume(true)}
                            onPreview={handlePreview}
                            error={fieldErrors.resume}
                        />
                    </div>

                    <div className="space-y-6">
                        <section>
                            <h3 className="mb-3 text-sm font-bold text-gray-800">Identity</h3>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <label>
                                    <span className={LC}>Full name *</span>
                                    <input
                                        value={form.full_name}
                                        onChange={(e) => setField('full_name', e.target.value)}
                                        onBlur={() => validateField('full_name')}
                                        className={fieldErrors.full_name ? IC_ERR : IC}
                                    />
                                    {fieldErrors.full_name ? (
                                        <p className="mt-0.5 text-xs text-red-500">{fieldErrors.full_name}</p>
                                    ) : null}
                                </label>
                                <label>
                                    <span className={LC}>Primary email *</span>
                                    <input
                                        type="email"
                                        value={form.primary_email}
                                        onChange={(e) => setField('primary_email', e.target.value)}
                                        onBlur={() => validateField('primary_email')}
                                        className={fieldErrors.primary_email ? IC_ERR : IC}
                                    />
                                    {fieldErrors.primary_email ? (
                                        <p className="mt-0.5 text-xs text-red-500">{fieldErrors.primary_email}</p>
                                    ) : null}
                                </label>
                                <label>
                                    <span className={LC}>Phone</span>
                                    <input
                                        value={form.phone}
                                        onChange={(e) => setField('phone', e.target.value)}
                                        placeholder={PHONE_EXAMPLE_PLACEHOLDER}
                                        className={fieldErrors.phone ? IC_ERR : IC}
                                    />
                                    {fieldErrors.phone ? (
                                        <p className="mt-0.5 text-xs text-red-500">{fieldErrors.phone}</p>
                                    ) : null}
                                </label>
                            </div>
                        </section>

                        <section>
                            <h3 className="mb-3 text-sm font-bold text-gray-800">Professional</h3>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                {(
                                    [
                                        ['current_title', 'Current title'],
                                        ['current_designation', 'Current designation'],
                                        ['current_company', 'Current company'],
                                        ['designation_applied_for', 'Role applied for'],
                                        ['industry_designation', 'Industry designation'],
                                        ['years_of_experience', 'Years of experience'],
                                        ['notice_period', 'Notice period'],
                                        ['expected_joining', 'Expected joining'],
                                    ] as const
                                ).map(([key, label]) => (
                                    <label key={key}>
                                        <span className={LC}>{label}</span>
                                        <input
                                            type={key === 'expected_joining' ? 'date' : key === 'years_of_experience' ? 'number' : 'text'}
                                            step={key === 'years_of_experience' ? '0.01' : undefined}
                                            value={form[key]}
                                            onChange={(e) => setField(key, e.target.value)}
                                            className={IC}
                                        />
                                    </label>
                                ))}
                            </div>
                        </section>

                        <section>
                            <h3 className="mb-3 text-sm font-bold text-gray-800">Location & Compensation</h3>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <label>
                                    <span className={LC}>Current location</span>
                                    <input value={form.current_location} onChange={(e) => setField('current_location', e.target.value)} className={IC} />
                                </label>
                                <label>
                                    <span className={LC}>Preferred location</span>
                                    <input value={form.preferred_location} onChange={(e) => setField('preferred_location', e.target.value)} className={IC} />
                                </label>
                                <label>
                                    <span className={LC}>Current CTC</span>
                                    <input type="number" value={form.current_ctc} onChange={(e) => setField('current_ctc', e.target.value)} className={IC} />
                                </label>
                                <label>
                                    <span className={LC}>Expected CTC</span>
                                    <input type="number" value={form.expected_ctc} onChange={(e) => setField('expected_ctc', e.target.value)} className={IC} />
                                </label>
                            </div>
                        </section>

                        <section>
                            <h3 className="mb-3 text-sm font-bold text-gray-800">Profiles & Taxonomy</h3>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <label>
                                    <span className={LC}>LinkedIn URL</span>
                                    <input value={form.linkedin_url} onChange={(e) => setField('linkedin_url', e.target.value)} className={IC} />
                                </label>
                                <label>
                                    <span className={LC}>GitHub URL</span>
                                    <input value={form.github_url} onChange={(e) => setField('github_url', e.target.value)} className={IC} />
                                </label>
                                <label>
                                    <span className={LC}>Portfolio URL</span>
                                    <input value={form.portfolio_url} onChange={(e) => setField('portfolio_url', e.target.value)} className={IC} />
                                </label>
                                <label>
                                    <span className={LC}>Status</span>
                                    <select value={form.status} onChange={(e) => setField('status', e.target.value)} className={IC}>
                                        {CANDIDATE_STATUS_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    <span className={LC}>Source</span>
                                    <select value={form.source} onChange={(e) => setField('source', e.target.value)} className={IC}>
                                        {SOURCE_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="sm:col-span-2">
                                    <span className={LC}>Skills (comma-separated)</span>
                                    <input value={form.skills} onChange={(e) => setField('skills', e.target.value)} className={IC} placeholder="React, Node.js, AWS" />
                                </label>
                                <label className="sm:col-span-2">
                                    <span className={LC}>Tags (comma-separated)</span>
                                    <input value={form.tags} onChange={(e) => setField('tags', e.target.value)} className={IC} />
                                </label>
                            </div>
                        </section>
                    </div>

                    <footer className="sticky bottom-0 -mx-6 mt-6 flex justify-end gap-2 border-t border-gray-100 bg-white px-6 py-4">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-lg bg-[#7C3AED] px-5 py-2 text-sm font-semibold text-white hover:bg-[#6D28D9] disabled:opacity-50"
                        >
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                            {isEdit ? 'Save Changes' : 'Add Candidate'}
                        </button>
                    </footer>
                </form>
            </div>
        </ModalBackdrop>
    );
}
