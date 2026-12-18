'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormActionFooter } from '@/components/ui/FormActionFooter';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { StatusDropdown } from '@/components/ui/StatusDropdown';
import { Search, Filter, Download, FileEdit, Check, Loader2, X, Mail, Trash2 } from 'lucide-react';
import { leadsService, type LeadListItem, type LeadWritePayload } from '@/modules/leads/services/leadsService';
import {
    buildInlineLeadDraft,
    buildLeadPatchPayload,
    hasLeadFieldErrors,
    inlineFieldsForCell,
    isRequiredLeadField,
    leadFieldConfig,
    leadModalFields,
    LEAD_SOURCE_OPTIONS,
    LEAD_STATUS_DROPDOWN_OPTIONS,
    LEAD_STATUS_OPTIONS,
    normalizeLeadDraft,
    type InlineLeadDraft,
    type InlineLeadField,
    type LeadFormErrors,
    type LeadFormField,
    validateLeadFields,
} from '@/modules/leads/leadFieldConfig';
import { PHONE_EXAMPLE_PLACEHOLDER } from '@/modules/candidates/validation/candidateValidation';
import { buildFormErrorsFromApiError, getApiError } from '@/lib/apiUtils';
import { TablePagination } from '@/components/ui/TablePagination';
import { DEFAULT_TABLE_PAGE_SIZE } from '@/lib/paginationUtils';
import { cn } from '@/lib/utils';
import {
    TABLE_HEAD_CELL_CLASS,
    TABLE_HEADER_BORDER_CLASS,
    TABLE_HEADER_CLASS,
} from '@/shared/table/tableStyles';

type Lead = LeadListItem & { email: string; status: string };
type InlineDebugSnapshot = {
    original: Partial<InlineLeadDraft>;
    draft: Partial<InlineLeadDraft>;
    payload?: LeadWritePayload;
    response?: LeadListItem;
    activeCell?: { id: number; field: InlineLeadField } | null;
    requestDurationMs?: number;
    responseStatus?: number;
    invalidationLog?: string[];
    skipped?: boolean;
    rollback?: boolean;
};

const STATUS_FILTERS = ['All Status', 'New', 'Contacted', 'Active', 'Dormant', 'Blocked'];
const REQUIRED_MARK = <span className="text-red-500">*</span>;
const FIELD_ERROR_CLASS = 'mt-1 text-xs font-medium text-red-600';
const DEBUG_INLINE_EDIT = process.env.NEXT_PUBLIC_DEBUG_INLINE_EDIT === 'true';

function LeadFieldLabel({
    children,
    field,
    className,
}: {
    children: ReactNode;
    field: LeadFormField;
    className?: string;
}) {
    return (
        <label className={className}>
            {children} {isRequiredLeadField(field) ? REQUIRED_MARK : null}
        </label>
    );
}

function validateLeadDraft(payload: Partial<LeadWritePayload>, fields: LeadFormField[]): LeadFormErrors {
    return validateLeadFields(payload, fields);
}

const getStatusBadge = (statusRaw: string) => {
    const status = (statusRaw || '').toLowerCase();
    const labelMap: Record<string, string> = {
        new: 'New Contact',
        contacted: 'Contacted',
        active: 'Active (Sending Jobs)',
        dormant: 'Dormant',
        blocked: 'Blocked / Spam',
    };
    const label = labelMap[status] || statusRaw || 'Unknown';

    if (status === 'active') return <Badge variant="success">{label}</Badge>;
    if (status === 'blocked') return <Badge variant="error">{label}</Badge>;
    if (status === 'new' || status === 'contacted') return <Badge variant="info">{label}</Badge>;
    return <Badge variant="default">{label}</Badge>;
};

function LeadModal({
    lead,
    onClose,
    onSuccess,
}: {
    lead?: Lead | null;
    onClose: () => void;
    onSuccess: (saved: LeadListItem) => void;
}) {
    const [form, setForm] = useState<LeadWritePayload>({
        first_name: lead?.first_name ?? '',
        last_name: lead?.last_name ?? '',
        email: lead?.email ?? '',
        phone: lead?.phone ?? '',
        role: lead?.role ?? '',
        company_name: lead?.company_name ?? '',
        lead_source: lead?.lead_source ?? 'manual',
        status: lead?.status ?? 'new',
    });
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<LeadFormErrors>({});

    useEffect(() => {
        setForm({
            first_name: lead?.first_name ?? '',
            last_name: lead?.last_name ?? '',
            email: lead?.email ?? '',
            phone: lead?.phone ?? '',
            role: lead?.role ?? '',
            company_name: lead?.company_name ?? '',
            lead_source: lead?.lead_source ?? 'manual',
            status: lead?.status ?? 'new',
        });
        setErrors({});
    }, [lead]);

    const inputCls = 'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500';
    const labelCls = 'block text-xs font-semibold text-gray-600 mb-1';

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        setErrors({});
        try {
            const payload = normalizeLeadDraft(form) as LeadWritePayload;
            const clientErrors = validateLeadDraft(payload, [...leadModalFields]);
            if (hasLeadFieldErrors(clientErrors)) {
                setErrors(clientErrors);
                setSubmitting(false);
                return;
            }
            const saved = lead?.id
                ? await leadsService.updateLead(lead.id, payload)
                : await leadsService.createLead(payload);
            onSuccess(saved);
            onClose();
        } catch (err) {
            setErrors(buildFormErrorsFromApiError(err, `Failed to ${lead ? 'update' : 'create'} client.`));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <ModalBackdrop onClose={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <div>
                        <h2 className="text-lg font-bold text-gray-900">{lead ? 'Edit Client' : 'Add New Client'}</h2>
                        <p className="text-sm text-gray-400">{lead ? 'Update client details' : 'Create a new client contact'}</p>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <form id="lead-modal-form" onSubmit={submit} className="px-6 py-5 space-y-4 overflow-y-auto flex-1 min-h-0">
                    {errors.general && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{errors.general}</div>}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <LeadFieldLabel field="first_name" className={labelCls}>First Name</LeadFieldLabel>
                            <input value={form.first_name || ''} onChange={(e) => setForm((p) => ({ ...p, first_name: e.target.value }))} className={cn(inputCls, errors.first_name && 'border-red-400 focus:ring-red-400')} aria-invalid={Boolean(errors.first_name)} aria-required={isRequiredLeadField('first_name')} aria-describedby={errors.first_name ? 'lead-form-first-name-error' : undefined} />
                            {errors.first_name && <p id="lead-form-first-name-error" className={FIELD_ERROR_CLASS}>{errors.first_name}</p>}
                        </div>
                        <div>
                            <LeadFieldLabel field="last_name" className={labelCls}>Last Name</LeadFieldLabel>
                            <input value={form.last_name || ''} onChange={(e) => setForm((p) => ({ ...p, last_name: e.target.value }))} className={inputCls} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <LeadFieldLabel field="email" className={labelCls}>Email</LeadFieldLabel>
                            <input type="email" value={form.email || ''} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} className={cn(inputCls, errors.email && 'border-red-400 focus:ring-red-400')} aria-invalid={Boolean(errors.email)} aria-required={isRequiredLeadField('email')} aria-describedby={errors.email ? 'lead-form-email-error' : undefined} />
                            {errors.email && <p id="lead-form-email-error" className={FIELD_ERROR_CLASS}>{errors.email}</p>}
                        </div>
                        <div>
                            <LeadFieldLabel field="phone" className={labelCls}>Phone</LeadFieldLabel>
                            <input
                                type="tel"
                                inputMode="tel"
                                autoComplete="tel"
                                value={form.phone || ''}
                                onChange={(e) => {
                                    setForm((p) => ({ ...p, phone: e.target.value }));
                                    if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
                                }}
                                placeholder={PHONE_EXAMPLE_PLACEHOLDER}
                                className={cn(inputCls, errors.phone && 'border-red-400 focus:ring-red-400')}
                                aria-invalid={Boolean(errors.phone)}
                                aria-describedby={errors.phone ? 'lead-form-phone-error' : undefined}
                            />
                            {errors.phone && (
                                <p id="lead-form-phone-error" className={FIELD_ERROR_CLASS}>
                                    {errors.phone}
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <LeadFieldLabel field="role" className={labelCls}>Role</LeadFieldLabel>
                            <input value={form.role || ''} onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))} className={inputCls} />
                        </div>
                        <div>
                            <LeadFieldLabel field="company_name" className={labelCls}>Company</LeadFieldLabel>
                            <input value={form.company_name || ''} onChange={(e) => setForm((p) => ({ ...p, company_name: e.target.value }))} className={inputCls} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <LeadFieldLabel field="status" className={labelCls}>Status</LeadFieldLabel>
                            <select value={form.status || 'new'} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className={inputCls}>
                                {LEAD_STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                        </div>
                        <div>
                            <LeadFieldLabel field="lead_source" className={labelCls}>Source</LeadFieldLabel>
                            <select value={form.lead_source || 'manual'} onChange={(e) => setForm((p) => ({ ...p, lead_source: e.target.value }))} className={inputCls}>
                                {LEAD_SOURCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                        </div>
                    </div>
                </form>
                <FormActionFooter
                    sticky
                    saveStatus={submitting ? 'saving' : 'saved'}
                    secondaryActions={
                        <button
                            type="button"
                            onClick={onClose}
                            className="inline-flex h-10 items-center rounded-lg border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                        >
                            Cancel
                        </button>
                    }
                    primaryAction={{
                        label: lead ? 'Save Changes' : 'Create Client',
                        type: 'submit',
                        form: 'lead-modal-form',
                        disabled: submitting,
                        loading: submitting,
                        ariaLabel: lead ? 'Save client changes' : 'Create client',
                    }}
                />
            </div>
        </ModalBackdrop>
    );
}

function LeadsPageInner() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const returnToRef = useRef<string | null>(null);
    const [leads, setLeads] = useState<Lead[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [statsLoading, setStatsLoading] = useState(true);
    const [leadStats, setLeadStats] = useState({ total: 0, new: 0, active: 0, blocked: 0 });
    const [searchTerm, setSearchTerm] = useState('');
    const [searchDebounced, setSearchDebounced] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('All Status');
    const [currentPage, setCurrentPage] = useState(1);
    const PAGE_SIZE = DEFAULT_TABLE_PAGE_SIZE;
    const [error, setError] = useState('');
    const [showLeadModal, setShowLeadModal] = useState(false);
    const [editingLead, setEditingLead] = useState<Lead | null>(null);
    const [inlineEditingCell, setInlineEditingCell] = useState<{ id: number; field: InlineLeadField } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<InlineLeadDraft | null>(null);
    const [inlineOriginalDraft, setInlineOriginalDraft] = useState<InlineLeadDraft | null>(null);
    const [inlineErrors, setInlineErrors] = useState<LeadFormErrors>({});
    const [inlineDebug, setInlineDebug] = useState<InlineDebugSnapshot | null>(null);
    const [inlineSavingKey, setInlineSavingKey] = useState<string | null>(null);
    const [showDeleteModal, setShowDeleteModal] = useState<Lead | null>(null);
    const [deleting, setDeleting] = useState(false);
    const inlineMutationSeqRef = useRef(0);
    const activeInlineEditKeyRef = useRef<string | null>(null);

    useEffect(() => {
        const timer = setTimeout(() => {
            setSearchDebounced((prev) => {
                if (prev !== searchTerm) {
                    setCurrentPage(1);
                }
                return searchTerm;
            });
        }, 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const listStatusParam =
        statusFilter !== 'All Status' ? statusFilter.toLowerCase() : undefined;

    const loadStats = useCallback(async () => {
        setStatsLoading(true);
        try {
            // Sequential count requests avoid a 401 refresh burst on page reload
            // (parallel calls were racing the single-refresh-token rotation path).
            const total = await leadsService.getLeadCount();
            const newCount = await leadsService.getLeadCount({ status: 'new' });
            const activeCount = await leadsService.getLeadCount({ status: 'active' });
            const blockedCount = await leadsService.getLeadCount({ status: 'blocked' });
            setLeadStats({ total, new: newCount, active: activeCount, blocked: blockedCount });
        } catch {
            setLeadStats({ total: 0, new: 0, active: 0, blocked: 0 });
        } finally {
            setStatsLoading(false);
        }
    }, []);

    const loadLeads = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
        if (!silent) setIsLoading(true);
        setError('');
        try {
            const response = await leadsService.getLeadsList({
                page: currentPage,
                size: PAGE_SIZE,
                search: searchDebounced.trim() || undefined,
                status: listStatusParam,
            });
            const rows: Lead[] = (response.results ?? []).map((row) => ({
                ...row,
                email: row.email ?? '',
                status: row.status ?? '',
            }));
            setLeads(rows);
            setTotalCount(response.count ?? 0);
        } catch (err) {
            setError(getApiError(err) || 'Failed to load clients.');
            setLeads([]);
            setTotalCount(0);
        } finally {
            if (!silent) setIsLoading(false);
        }
    }, [currentPage, PAGE_SIZE, searchDebounced, listStatusParam]);

    useEffect(() => {
        let cancelled = false;
        async function loadPageData() {
            await loadLeads();
            if (!cancelled) {
                await loadStats();
            }
        }
        void loadPageData();
        return () => {
            cancelled = true;
        };
    }, [loadLeads, loadStats]);
    const inlineInputCls = 'h-8 w-full min-w-0 max-w-full rounded-lg border border-indigo-200 bg-white px-2.5 text-[12px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-400';

    const openLeadEditor = (lead?: Lead | null) => {
        setInlineEditingCell(null);
        setInlineDraft(null);
        setInlineOriginalDraft(null);
        setInlineErrors({});
        setInlineDebug(null);
        setEditingLead(lead ?? null);
        setShowLeadModal(true);
    };

    /** Auto-open Add New Client when navigated from Post New Job with ?add=1 */
    useEffect(() => {
        if (searchParams.get('add') !== '1') return;
        const returnTo = searchParams.get('returnTo');
        if (returnTo) returnToRef.current = returnTo;
        openLeadEditor();
        router.replace('/clients', { scroll: false });
    }, [searchParams, router]);

    const startInlineEdit = (lead: Lead, field: InlineLeadField) => {
        if (inlineSavingKey) return;
        const draft = buildInlineLeadDraft(lead);
        const key = `${lead.id}:${field}`;
        activeInlineEditKeyRef.current = key;
        setInlineEditingCell({ id: lead.id, field });
        setInlineDraft(draft);
        setInlineOriginalDraft(draft);
        setInlineErrors({});
        setInlineDebug(null);
    };

    const cancelInlineEdit = (options?: { preserveDebug?: boolean }) => {
        activeInlineEditKeyRef.current = null;
        setInlineEditingCell(null);
        setInlineDraft(null);
        setInlineOriginalDraft(null);
        setInlineErrors({});
        if (!options?.preserveDebug) setInlineDebug(null);
    };

    const isEditingCell = (lead: Lead, field: InlineLeadField) =>
        inlineEditingCell?.id === lead.id && inlineEditingCell?.field === field;

    const inlineFieldError = (field: LeadFormField) => inlineErrors[field];

    const handleInlineKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLSelectElement>, lead: Lead) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            void saveInlineEdit(lead);
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            cancelInlineEdit();
        }
    };

    const saveInlineEdit = async (lead: Lead) => {
        const activeCell = inlineEditingCell;
        const draft = inlineDraft;
        if (!activeCell || !draft || activeCell.id !== lead.id || inlineSavingKey) return;
        const key = `${lead.id}:${activeCell.field}`;
        const mutationSeq = inlineMutationSeqRef.current + 1;
        inlineMutationSeqRef.current = mutationSeq;
        setInlineSavingKey(key);
        setInlineErrors({});
        const original = inlineOriginalDraft ?? buildInlineLeadDraft(lead);
        const previousRows = leads;
        try {
            const fields = inlineFieldsForCell(activeCell.field);
            const payload = buildLeadPatchPayload(original, draft, fields);
            const clientErrors = validateLeadDraft(payload, fields);
            if (hasLeadFieldErrors(clientErrors)) {
                setInlineErrors(clientErrors);
                setInlineDebug({
                    original,
                    draft,
                    payload,
                    activeCell,
                });
                return;
            }
            if (Object.keys(payload).length === 0) {
                setInlineDebug({
                    original,
                    draft,
                    payload,
                    activeCell,
                    skipped: true,
                    invalidationLog: ['Skipped PATCH because normalized draft matches original values.'],
                });
                cancelInlineEdit({ preserveDebug: true });
                return;
            }
            const optimisticRow: Lead = {
                ...lead,
                ...payload,
                email: payload.email ?? lead.email,
                status: payload.status ?? lead.status,
            };
            setLeads((prev) => prev.map((item) => (item.id === lead.id ? optimisticRow : item)));
            const { lead: saved, status: responseStatus, durationMs } = await leadsService.updateLeadWithMeta(lead.id, payload);
            if (inlineMutationSeqRef.current !== mutationSeq || activeInlineEditKeyRef.current !== key) {
                return;
            }
            setLeads((prev) =>
                prev.map((item) =>
                    item.id === saved.id
                        ? { ...item, ...saved, email: saved.email ?? '', status: saved.status ?? '' }
                        : item
                )
            );
            setInlineDebug({
                original,
                draft,
                payload,
                response: saved,
                activeCell,
                requestDurationMs: durationMs,
                responseStatus,
                invalidationLog: ['Optimistically updated row.', 'PATCH succeeded.', 'Triggered silent client list refetch.'],
            });
            cancelInlineEdit({ preserveDebug: true });
            void loadLeads({ silent: true });
            void loadStats();
        } catch (err) {
            const next = buildFormErrorsFromApiError(err, 'Failed to update client.');
            if (inlineMutationSeqRef.current === mutationSeq) {
                setLeads(previousRows);
            }
            setInlineErrors(next);
            setInlineDebug({
                original,
                draft,
                activeCell,
                rollback: true,
                invalidationLog: ['PATCH failed.', 'Rolled back optimistic row update.'],
            });
        } finally {
            if (inlineMutationSeqRef.current === mutationSeq) {
                setInlineSavingKey(null);
            }
        }
    };

    const handleDeleteLead = async () => {
        if (!showDeleteModal?.id) return;
        setDeleting(true);
        try {
            await leadsService.deleteLead(showDeleteModal.id);
            setShowDeleteModal(null);
            void loadLeads({ silent: true });
            void loadStats();
        } catch (err) {
            alert(getApiError(err) || 'Failed to delete client.');
        } finally {
            setDeleting(false);
        }
    };

    const renderInlineControls = (lead: Lead, field: InlineLeadField) => {
        const saving = inlineSavingKey === `${lead.id}:${field}`;
        return (
            <div className="space-y-1.5">
                {inlineErrors.general && <p className={FIELD_ERROR_CLASS}>{inlineErrors.general}</p>}
                <div className="flex items-center gap-1">
                    <button type="button" onClick={() => void saveInlineEdit(lead)} disabled={saving} className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent)] text-[var(--text-inverse)] hover:bg-[var(--accent-hover)] disabled:opacity-60" aria-label="Save inline client edit">
                        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" onClick={() => cancelInlineEdit()} disabled={saving} className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60" aria-label="Cancel inline client edit">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
                {DEBUG_INLINE_EDIT && inlineDebug && (
                    <details className="rounded-md bg-gray-50 p-2 text-[11px] text-gray-600">
                        <summary className="cursor-pointer font-semibold text-gray-700">Inline edit debug</summary>
                        <pre className="mt-1 whitespace-pre-wrap break-words">
                            {JSON.stringify(inlineDebug, null, 2)}
                        </pre>
                    </details>
                )}
            </div>
        );
    };

    const inlineDebugPayload = DEBUG_INLINE_EDIT && inlineDebug
        ? {
            ...inlineDebug,
            activeEditingCell: inlineEditingCell,
            inlineSavingKey,
        }
        : null;

    const handleExportCsv = async () => {
        try {
            const params: { search?: string; status?: string } = {};
            const term = searchTerm.trim();
            if (term) params.search = term;
            if (statusFilter !== 'All Status') params.status = statusFilter.toLowerCase();

            const blob = await leadsService.exportLeadsCsvBlob(params);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'clients_export.csv';
            a.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            console.error('Export failed', err);
            alert(getApiError(err) || 'Export failed.');
        }
    };

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-[var(--text-strong)]">Clients</h1>
                    <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">Track and manage all your client contacts.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                    <Button variant="outline" className="gap-2" onClick={() => void handleExportCsv()}>
                        <Download className="h-4 w-4" />
                        Export
                    </Button>
                    <Button variant="primary" className="gap-2" onClick={() => openLeadEditor()}>
                        Add New Client
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Total Clients</p><p className="mt-2 text-2xl font-semibold text-gray-900">{statsLoading ? '—' : leadStats.total}</p></CardContent></Card>
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">New Contacts</p><p className="mt-2 text-2xl font-semibold text-gray-900">{statsLoading ? '—' : leadStats.new}</p></CardContent></Card>
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Active Clients</p><p className="mt-2 text-2xl font-semibold text-gray-900">{statsLoading ? '—' : leadStats.active}</p></CardContent></Card>
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Blocked / Spam</p><p className="mt-2 text-2xl font-semibold text-gray-900">{statsLoading ? '—' : leadStats.blocked}</p></CardContent></Card>
            </div>

            <Card>
                <CardContent className="p-0">
                    <div className="flex flex-col sm:flex-row items-center gap-3 px-5 py-4 border-b border-gray-100">
                        <div className="relative w-full sm:flex-1 min-w-0 sm:max-w-md">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                            <input
                                type="text"
                                placeholder="Search by name, email, or company..."
                                className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                        <div className="flex items-center gap-2 ml-auto">
                            <div className="relative">
                                <select
                                    className="appearance-none pl-3 pr-8 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                                    value={statusFilter}
                                    onChange={(e) => {
                                        setStatusFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                >
                                    {STATUS_FILTERS.map((s) => <option key={s}>{s}</option>)}
                                </select>
                                <Filter className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                            </div>
                        </div>
                    </div>

                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader className={TABLE_HEADER_CLASS}>
                                <TableRow className={cn(TABLE_HEADER_BORDER_CLASS, 'hover:bg-transparent')}>
                                    <TableHead className={cn(TABLE_HEAD_CELL_CLASS, 'text-left')}>Client</TableHead>
                                    <TableHead className={cn(TABLE_HEAD_CELL_CLASS, 'text-left')}>Company</TableHead>
                                    <TableHead className={cn(TABLE_HEAD_CELL_CLASS, 'text-left')}>Status</TableHead>
                                    <TableHead className={cn(TABLE_HEAD_CELL_CLASS, 'text-left')}>Source</TableHead>
                                    <TableHead className={cn(TABLE_HEAD_CELL_CLASS, 'text-left')}>Created</TableHead>
                                    <TableHead className={cn(TABLE_HEAD_CELL_CLASS, 'text-right min-w-[140px] pr-3')}>Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {isLoading ? (
                                    Array.from({ length: 5 }).map((_, i) => (
                                        <TableRow key={i}>
                                            {Array.from({ length: 6 }).map((__, j) => (
                                                <TableCell key={j}>
                                                    <div className="h-4 bg-gray-100 rounded animate-pulse" style={{ width: j === 0 ? '140px' : '80px' }} />
                                                </TableCell>
                                            ))}
                                        </TableRow>
                                    ))
                                ) : leads.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6} className="py-10 text-center text-sm text-gray-500">
                                            No clients found. Try adjusting your search.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    leads.map((lead) => {
                                        const fullName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim();
                                        return (
                                            <TableRow key={lead.id}>
                                                <TableCell className="whitespace-normal align-top min-w-0 max-w-[14rem]">
                                                    {isEditingCell(lead, 'first_name') && inlineDraft ? (
                                                        <div className="min-w-0 space-y-1.5">
                                                            <div>
                                                                <LeadFieldLabel field="first_name" className="mb-1 block text-[11px] font-semibold text-gray-600">First name</LeadFieldLabel>
                                                                <input autoFocus value={inlineDraft.first_name} onKeyDown={(e) => handleInlineKeyDown(e, lead)} onChange={(e) => setInlineDraft((p) => (p ? { ...p, first_name: e.target.value } : p))} className={cn(inlineInputCls, inlineFieldError('first_name') && 'border-red-400 focus:ring-red-400')} placeholder="First name" aria-invalid={Boolean(inlineFieldError('first_name'))} aria-required={isRequiredLeadField('first_name')} aria-describedby={inlineFieldError('first_name') ? `lead-inline-${lead.id}-first-name-error` : undefined} disabled={inlineSavingKey === `${lead.id}:first_name`} />
                                                                {inlineFieldError('first_name') && <p id={`lead-inline-${lead.id}-first-name-error`} className={FIELD_ERROR_CLASS} role="alert">{inlineFieldError('first_name')}</p>}
                                                            </div>
                                                            <div>
                                                                <LeadFieldLabel field="last_name" className="mb-1 block text-[11px] font-semibold text-gray-600">Last name</LeadFieldLabel>
                                                                <input value={inlineDraft.last_name} onKeyDown={(e) => handleInlineKeyDown(e, lead)} onChange={(e) => setInlineDraft((p) => (p ? { ...p, last_name: e.target.value } : p))} className={inlineInputCls} placeholder="Last name" aria-required={isRequiredLeadField('last_name')} disabled={inlineSavingKey === `${lead.id}:first_name`} />
                                                            </div>
                                                            {renderInlineControls(lead, 'first_name')}
                                                        </div>
                                                    ) : (
                                                        <div className="font-medium text-gray-900" onDoubleClick={() => startInlineEdit(lead, 'first_name')} title="Double-click to edit">{fullName}</div>
                                                    )}
                                                    {!isEditingCell(lead, 'first_name') &&
                                                        (isEditingCell(lead, 'email') && inlineDraft ? (
                                                            <div className="mt-1.5 min-w-0 space-y-1.5">
                                                                <LeadFieldLabel field="email" className="mb-1 block text-[11px] font-semibold text-gray-600">Email</LeadFieldLabel>
                                                                <input autoFocus type="email" value={inlineDraft.email} onKeyDown={(e) => handleInlineKeyDown(e, lead)} onChange={(e) => setInlineDraft((p) => (p ? { ...p, email: e.target.value } : p))} className={cn(inlineInputCls, inlineFieldError('email') && 'border-red-400 focus:ring-red-400')} placeholder="Email" aria-invalid={Boolean(inlineFieldError('email'))} aria-required={isRequiredLeadField('email')} aria-describedby={inlineFieldError('email') ? `lead-inline-${lead.id}-email-error` : undefined} disabled={inlineSavingKey === `${lead.id}:email`} />
                                                                {inlineFieldError('email') && <p id={`lead-inline-${lead.id}-email-error`} className={FIELD_ERROR_CLASS} role="alert">{inlineFieldError('email')}</p>}
                                                                {renderInlineControls(lead, 'email')}
                                                            </div>
                                                        ) : (
                                                            <div className="mt-1.5 text-xs text-gray-500" onDoubleClick={() => startInlineEdit(lead, 'email')} title="Double-click to edit">{lead.email}</div>
                                                        ))}
                                                </TableCell>
                                                <TableCell className="whitespace-normal align-top min-w-0 max-w-[12rem]">
                                                    {isEditingCell(lead, 'company_name') && inlineDraft ? (
                                                        <div className="min-w-0 space-y-1.5">
                                                            <LeadFieldLabel field="company_name" className="mb-1 block text-[11px] font-semibold text-gray-600">Company</LeadFieldLabel>
                                                            <input autoFocus value={inlineDraft.company_name} onKeyDown={(e) => handleInlineKeyDown(e, lead)} onChange={(e) => setInlineDraft((p) => (p ? { ...p, company_name: e.target.value } : p))} className={inlineInputCls} placeholder="Company" aria-required={isRequiredLeadField('company_name')} disabled={inlineSavingKey === `${lead.id}:company_name`} />
                                                            {renderInlineControls(lead, 'company_name')}
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <div className="text-sm text-gray-900" onDoubleClick={() => startInlineEdit(lead, 'company_name')} title="Double-click to edit">{lead.company_name || '—'}</div>
                                                            {lead.role ? <div className="text-xs text-gray-500">{lead.role}</div> : null}
                                                        </>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    {isEditingCell(lead, 'status') && inlineDraft ? (
                                                        <div className="space-y-1.5">
                                                            <LeadFieldLabel field="status" className="mb-1 block text-[11px] font-semibold text-gray-600">Status</LeadFieldLabel>
                                                            <StatusDropdown
                                                                autoFocus
                                                                variant="plain"
                                                                className="min-w-0 w-full"
                                                                triggerClassName={inlineInputCls}
                                                                value={inlineDraft.status}
                                                                options={LEAD_STATUS_DROPDOWN_OPTIONS}
                                                                onChange={(next) => setInlineDraft((p) => (p ? { ...p, status: next } : p))}
                                                                disabled={inlineSavingKey === `${lead.id}:status`}
                                                                ariaLabel="Client status"
                                                            />
                                                            {renderInlineControls(lead, 'status')}
                                                        </div>
                                                    ) : (
                                                        <div onDoubleClick={() => startInlineEdit(lead, 'status')} title="Double-click to edit">{getStatusBadge(lead.status)}</div>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-sm text-gray-700">
                                                    {isEditingCell(lead, 'lead_source') && inlineDraft ? (
                                                        <div className="space-y-1.5">
                                                            <LeadFieldLabel field="lead_source" className="mb-1 block text-[11px] font-semibold text-gray-600">Source</LeadFieldLabel>
                                                            <select autoFocus value={inlineDraft.lead_source} onKeyDown={(e) => handleInlineKeyDown(e, lead)} onChange={(e) => setInlineDraft((p) => (p ? { ...p, lead_source: e.target.value } : p))} className={inlineInputCls} aria-required={isRequiredLeadField('lead_source')} disabled={inlineSavingKey === `${lead.id}:lead_source`}>
                                                                {LEAD_SOURCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                                            </select>
                                                            {renderInlineControls(lead, 'lead_source')}
                                                        </div>
                                                    ) : (
                                                        <div onDoubleClick={() => startInlineEdit(lead, 'lead_source')} title="Double-click to edit">{lead.lead_source || '—'}</div>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-sm text-gray-500">
                                                    {lead.created_at ? new Date(lead.created_at).toLocaleDateString() : '—'}
                                                </TableCell>
                                                <TableCell className="pr-3 pl-2 py-3.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex items-center justify-end gap-0.5">
                                                        <button
                                                            type="button"
                                                            title="Email"
                                                            disabled={!lead.email?.trim()}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                const em = lead.email?.trim();
                                                                if (em) window.open(`mailto:${em}`);
                                                            }}
                                                            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors disabled:opacity-40 disabled:pointer-events-none"
                                                        >
                                                            <Mail className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title="Edit"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openLeadEditor(lead);
                                                            }}
                                                            className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                                                        >
                                                            <FileEdit className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title="Delete"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setShowDeleteModal(lead);
                                                            }}
                                                            className="p-1.5 rounded-md text-red-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })
                                )}
                            </TableBody>
                        </Table>
                    </div>

                    <TablePagination
                        currentPage={currentPage}
                        totalCount={totalCount}
                        pageSize={PAGE_SIZE}
                        onPageChange={setCurrentPage}
                        entityLabel="clients"
                        isLoading={isLoading}
                    />
                </CardContent>
            </Card>

            {inlineDebugPayload && (
                <details className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
                    <summary className="cursor-pointer font-semibold">Last inline edit debug</summary>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words">
                        {JSON.stringify(inlineDebugPayload, null, 2)}
                    </pre>
                </details>
            )}

            {error && <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">{error}</div>}

            {showLeadModal && (
                <LeadModal
                    lead={editingLead}
                    onClose={() => {
                        setShowLeadModal(false);
                        setEditingLead(null);
                        if (returnToRef.current === 'jobs') {
                            returnToRef.current = null;
                            router.push('/jobs?postJob=1');
                        }
                    }}
                    onSuccess={(saved) => {
                        const row = { ...saved, email: saved.email ?? '', status: saved.status ?? '' } as Lead;
                        setLeads((prev) => {
                            const exists = prev.some((item) => item.id === saved.id);
                            return exists ? prev.map((item) => (item.id === saved.id ? row : item)) : [row, ...prev];
                        });
                        void loadLeads({ silent: true });
                        void loadStats();
                        if (returnToRef.current === 'jobs' && saved.id) {
                            returnToRef.current = null;
                            router.replace(`/jobs?postJob=1&clientId=${saved.id}`);
                        }
                    }}
                />
            )}

            {showDeleteModal && (
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
                    onClick={() => !deleting && setShowDeleteModal(null)}
                >
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col p-6" onClick={(e) => e.stopPropagation()}>
                        <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mb-4">
                            <Trash2 className="w-6 h-6 text-red-600" />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Delete client</h2>
                        <p className="text-sm text-gray-600 mb-6">
                            Are you sure you want to delete{' '}
                            <span className="font-semibold text-gray-900">
                                {`${showDeleteModal.first_name || ''} ${showDeleteModal.last_name || ''}`.trim() || 'this client'}
                            </span>
                            ? This cannot be undone.
                        </p>
                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setShowDeleteModal(null)}
                                disabled={deleting}
                                className="flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDeleteLead()}
                                disabled={deleting}
                                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition disabled:opacity-60"
                            >
                                {deleting ? 'Deleting…' : 'Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function LeadsPage() {
    return (
        <Suspense
            fallback={
                <div className="flex h-48 items-center justify-center text-sm font-medium text-gray-500">
                    Loading clients…
                </div>
            }
        >
            <LeadsPageInner />
        </Suspense>
    );
}
