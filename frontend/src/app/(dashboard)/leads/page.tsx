'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Search, Filter, Download, FileEdit, Check, Loader2, X, Mail, Trash2 } from 'lucide-react';
import { leadsService, type LeadListItem, type LeadWritePayload } from '@/modules/leads/services/leadsService';
import { getApiError } from '@/lib/apiUtils';
import { cn } from '@/lib/utils';

/** Table header cells — match candidates list */
const LEAD_TH = 'px-4 py-3 text-[11px] font-bold text-blue-600 uppercase tracking-wider whitespace-nowrap';

type Lead = LeadListItem & { email: string; status: string };
type InlineLeadField = 'first_name' | 'email' | 'company_name' | 'status' | 'lead_source';
type InlineLeadDraft = {
    first_name: string;
    last_name: string;
    email: string;
    company_name: string;
    status: string;
    lead_source: string;
};

const STATUS_FILTERS = ['All Status', 'New', 'Contacted', 'Active', 'Dormant', 'Blocked'];
const LEAD_STATUS_OPTIONS = ['new', 'contacted', 'active', 'dormant', 'blocked'];
const LEAD_SOURCE_OPTIONS = ['manual', 'linkedin', 'email', 'referral', 'job_portal', 'website', 'other'];

function buildInlineLeadDraft(lead: Lead): InlineLeadDraft {
    return {
        first_name: lead.first_name ?? '',
        last_name: lead.last_name ?? '',
        email: lead.email ?? '',
        company_name: lead.company_name ?? '',
        status: lead.status ?? 'new',
        lead_source: lead.lead_source ?? 'manual',
    };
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
    const [error, setError] = useState('');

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
        setError('');
    }, [lead]);

    const inputCls = 'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500';
    const labelCls = 'block text-xs font-semibold text-gray-600 mb-1';

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        setError('');
        try {
            const payload: LeadWritePayload = {
                first_name: form.first_name?.trim(),
                last_name: form.last_name?.trim(),
                email: form.email?.trim(),
                phone: form.phone?.trim(),
                role: form.role?.trim(),
                company_name: form.company_name?.trim(),
                lead_source: form.lead_source,
                status: form.status,
            };
            const saved = lead?.id
                ? await leadsService.updateLead(lead.id, payload)
                : await leadsService.createLead(payload);
            onSuccess(saved);
            onClose();
        } catch (err) {
            setError(getApiError(err) || `Failed to ${lead ? 'update' : 'create'} lead.`);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <div>
                        <h2 className="text-lg font-bold text-gray-900">{lead ? 'Edit Lead' : 'Add New Lead'}</h2>
                        <p className="text-sm text-gray-400">{lead ? 'Update lead details' : 'Create a new client lead'}</p>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <form onSubmit={submit} className="px-6 py-5 space-y-4 overflow-y-auto flex-1">
                    {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{error}</div>}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>First Name</label>
                            <input value={form.first_name || ''} onChange={(e) => setForm((p) => ({ ...p, first_name: e.target.value }))} className={inputCls} />
                        </div>
                        <div>
                            <label className={labelCls}>Last Name</label>
                            <input value={form.last_name || ''} onChange={(e) => setForm((p) => ({ ...p, last_name: e.target.value }))} className={inputCls} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Email</label>
                            <input type="email" value={form.email || ''} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} className={inputCls} />
                        </div>
                        <div>
                            <label className={labelCls}>Phone</label>
                            <input value={form.phone || ''} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} className={inputCls} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Role</label>
                            <input value={form.role || ''} onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))} className={inputCls} />
                        </div>
                        <div>
                            <label className={labelCls}>Company</label>
                            <input value={form.company_name || ''} onChange={(e) => setForm((p) => ({ ...p, company_name: e.target.value }))} className={inputCls} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Status</label>
                            <select value={form.status || 'new'} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className={inputCls}>
                                {LEAD_STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Source</label>
                            <select value={form.lead_source || 'manual'} onChange={(e) => setForm((p) => ({ ...p, lead_source: e.target.value }))} className={inputCls}>
                                {LEAD_SOURCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                        </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-4 border-t border-gray-100">
                        <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition">Cancel</button>
                        <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-bold text-white bg-[#8000ff] hover:bg-[#7000e6] disabled:opacity-60 rounded-lg transition">
                            {submitting ? 'Saving...' : lead ? 'Save Changes' : 'Create Lead'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default function LeadsPage() {
    const [leads, setLeads] = useState<Lead[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('All Status');
    const [error, setError] = useState('');
    const [showLeadModal, setShowLeadModal] = useState(false);
    const [editingLead, setEditingLead] = useState<Lead | null>(null);
    const [inlineEditingCell, setInlineEditingCell] = useState<{ id: number; field: InlineLeadField } | null>(null);
    const [inlineDraft, setInlineDraft] = useState<InlineLeadDraft | null>(null);
    const [inlineSavingKey, setInlineSavingKey] = useState<string | null>(null);
    const [showDeleteModal, setShowDeleteModal] = useState<Lead | null>(null);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        async function loadLeads() {
            setIsLoading(true);
            setError('');
            try {
                const response = await leadsService.getLeads();
                let data: LeadListItem[] = [];
                if (Array.isArray(response)) {
                    data = response;
                } else if (
                    response &&
                    typeof response === 'object' &&
                    'results' in response &&
                    Array.isArray((response as { results: unknown }).results)
                ) {
                    data = (response as { results: LeadListItem[] }).results;
                }
                const rows: Lead[] = data.map((row) => ({
                    ...row,
                    email: row.email ?? '',
                    status: row.status ?? '',
                }));
                setLeads(rows);
            } catch (err) {
                setError(getApiError(err) || 'Failed to load leads.');
            } finally {
                setIsLoading(false);
            }
        }

        loadLeads();
    }, []);

    const filteredLeads = leads.filter((lead) => {
        const fullName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim().toLowerCase();
        const term = searchTerm.toLowerCase();
        const matchesSearch =
            !term ||
            fullName.includes(term) ||
            lead.email.toLowerCase().includes(term) ||
            (lead.company_name || '').toLowerCase().includes(term);

        const matchesStatus =
            statusFilter === 'All Status' ||
            (lead.status || '').toLowerCase() === statusFilter.toLowerCase();

        return matchesSearch && matchesStatus;
    });

    const totalLeads = leads.length;
    const newLeads = leads.filter((l) => (l.status || '').toLowerCase() === 'new').length;
    const activeLeads = leads.filter((l) => (l.status || '').toLowerCase() === 'active').length;
    const blockedLeads = leads.filter((l) => (l.status || '').toLowerCase() === 'blocked').length;
    const inlineInputCls = 'h-8 w-full min-w-0 max-w-full rounded-lg border border-purple-200 bg-white px-2.5 text-[12px] text-gray-800 focus:outline-none focus:ring-2 focus:ring-purple-400';

    const openLeadEditor = (lead?: Lead | null) => {
        setInlineEditingCell(null);
        setInlineDraft(null);
        setEditingLead(lead ?? null);
        setShowLeadModal(true);
    };

    const startInlineEdit = (lead: Lead, field: InlineLeadField) => {
        setInlineEditingCell({ id: lead.id, field });
        setInlineDraft(buildInlineLeadDraft(lead));
    };

    const cancelInlineEdit = () => {
        setInlineEditingCell(null);
        setInlineDraft(null);
    };

    const isEditingCell = (lead: Lead, field: InlineLeadField) =>
        inlineEditingCell?.id === lead.id && inlineEditingCell.field === field;

    const saveInlineEdit = async (lead: Lead) => {
        if (!inlineEditingCell || !inlineDraft) return;
        const key = `${lead.id}:${inlineEditingCell.field}`;
        setInlineSavingKey(key);
        try {
            const payload: LeadWritePayload = {};
            if (inlineEditingCell.field === 'first_name') {
                payload.first_name = inlineDraft.first_name.trim();
                payload.last_name = inlineDraft.last_name.trim();
            }
            if (inlineEditingCell.field === 'email') payload.email = inlineDraft.email.trim();
            if (inlineEditingCell.field === 'company_name') payload.company_name = inlineDraft.company_name.trim();
            if (inlineEditingCell.field === 'status') payload.status = inlineDraft.status;
            if (inlineEditingCell.field === 'lead_source') payload.lead_source = inlineDraft.lead_source;
            const saved = await leadsService.updateLead(lead.id, payload);
            setLeads((prev) =>
                prev.map((item) =>
                    item.id === saved.id
                        ? { ...item, ...saved, email: saved.email ?? '', status: saved.status ?? '' }
                        : item
                )
            );
            cancelInlineEdit();
        } catch (err) {
            alert(getApiError(err) || 'Failed to update lead.');
        } finally {
            setInlineSavingKey(null);
        }
    };

    const handleDeleteLead = async () => {
        if (!showDeleteModal?.id) return;
        setDeleting(true);
        try {
            await leadsService.deleteLead(showDeleteModal.id);
            setLeads((prev) => prev.filter((l) => l.id !== showDeleteModal.id));
            setShowDeleteModal(null);
        } catch (err) {
            alert(getApiError(err) || 'Failed to delete lead.');
        } finally {
            setDeleting(false);
        }
    };

    const renderInlineControls = (lead: Lead, field: InlineLeadField) => {
        const saving = inlineSavingKey === `${lead.id}:${field}`;
        return (
            <div className="flex items-center gap-1">
                <button type="button" onClick={() => void saveInlineEdit(lead)} disabled={saving} className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-60">
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={cancelInlineEdit} disabled={saving} className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-60">
                    <X className="h-3.5 w-3.5" />
                </button>
            </div>
        );
    };

    return (
        <div className="flex flex-col gap-6">
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#31115F]">Leads</h1>
                    <p className="text-sm text-gray-500 mt-1">Track and manage all your client contacts.</p>
                </div>
                <div className="flex gap-3">
                    <Button variant="outline" className="gap-2">
                        <Download className="h-4 w-4" />
                        Export
                    </Button>
                    <Button variant="primary" className="gap-2" onClick={() => openLeadEditor()}>
                        Add New Lead
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Total Leads</p><p className="mt-2 text-2xl font-semibold text-gray-900">{isLoading ? '—' : totalLeads}</p></CardContent></Card>
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">New Contacts</p><p className="mt-2 text-2xl font-semibold text-gray-900">{isLoading ? '—' : newLeads}</p></CardContent></Card>
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Active Leads</p><p className="mt-2 text-2xl font-semibold text-gray-900">{isLoading ? '—' : activeLeads}</p></CardContent></Card>
                <Card><CardContent className="p-5"><p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Blocked / Spam</p><p className="mt-2 text-2xl font-semibold text-gray-900">{isLoading ? '—' : blockedLeads}</p></CardContent></Card>
            </div>

            <Card>
                <CardContent className="p-0">
                    <div className="flex flex-col sm:flex-row items-center gap-3 px-5 py-4 border-b border-gray-100">
                        <div className="relative flex-1 min-w-0 max-w-md">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                            <input
                                type="text"
                                placeholder="Search by name, email, or company..."
                                className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                        </div>
                        <div className="flex items-center gap-2 ml-auto">
                            <div className="relative">
                                <select
                                    className="appearance-none pl-3 pr-8 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                >
                                    {STATUS_FILTERS.map((s) => <option key={s}>{s}</option>)}
                                </select>
                                <Filter className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                            </div>
                        </div>
                    </div>

                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                                <TableRow className="border-b border-gray-100 hover:bg-transparent">
                                    <TableHead className={cn(LEAD_TH, 'text-left')}>Lead</TableHead>
                                    <TableHead className={cn(LEAD_TH, 'text-left')}>Company</TableHead>
                                    <TableHead className={cn(LEAD_TH, 'text-left')}>Status</TableHead>
                                    <TableHead className={cn(LEAD_TH, 'text-left')}>Source</TableHead>
                                    <TableHead className={cn(LEAD_TH, 'text-left')}>Created</TableHead>
                                    <TableHead className={cn(LEAD_TH, 'text-right min-w-[140px] pr-3')}>Actions</TableHead>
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
                                ) : filteredLeads.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6} className="py-10 text-center text-sm text-gray-500">
                                            No leads found. Try adjusting your search.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    filteredLeads.map((lead) => {
                                        const fullName = `${lead.first_name || ''} ${lead.last_name || ''}`.trim();
                                        return (
                                            <TableRow key={lead.id}>
                                                <TableCell className="whitespace-normal align-top min-w-0 max-w-[14rem]">
                                                    {isEditingCell(lead, 'first_name') && inlineDraft ? (
                                                        <div className="min-w-0 space-y-1.5">
                                                            <input value={inlineDraft.first_name} onChange={(e) => setInlineDraft((p) => (p ? { ...p, first_name: e.target.value } : p))} className={inlineInputCls} placeholder="First name" />
                                                            <input value={inlineDraft.last_name} onChange={(e) => setInlineDraft((p) => (p ? { ...p, last_name: e.target.value } : p))} className={inlineInputCls} placeholder="Last name" />
                                                            {renderInlineControls(lead, 'first_name')}
                                                        </div>
                                                    ) : (
                                                        <div className="font-medium text-gray-900" onDoubleClick={() => startInlineEdit(lead, 'first_name')} title="Double-click to edit">{fullName}</div>
                                                    )}
                                                    {!isEditingCell(lead, 'first_name') &&
                                                        (isEditingCell(lead, 'email') && inlineDraft ? (
                                                            <div className="mt-1.5 min-w-0 space-y-1.5">
                                                                <input type="email" value={inlineDraft.email} onChange={(e) => setInlineDraft((p) => (p ? { ...p, email: e.target.value } : p))} className={inlineInputCls} placeholder="Email" />
                                                                {renderInlineControls(lead, 'email')}
                                                            </div>
                                                        ) : (
                                                            <div className="mt-1.5 text-xs text-gray-500" onDoubleClick={() => startInlineEdit(lead, 'email')} title="Double-click to edit">{lead.email}</div>
                                                        ))}
                                                </TableCell>
                                                <TableCell className="whitespace-normal align-top min-w-0 max-w-[12rem]">
                                                    {isEditingCell(lead, 'company_name') && inlineDraft ? (
                                                        <div className="min-w-0 space-y-1.5">
                                                            <input value={inlineDraft.company_name} onChange={(e) => setInlineDraft((p) => (p ? { ...p, company_name: e.target.value } : p))} className={inlineInputCls} placeholder="Company" />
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
                                                            <select value={inlineDraft.status} onChange={(e) => setInlineDraft((p) => (p ? { ...p, status: e.target.value } : p))} className={inlineInputCls}>
                                                                {LEAD_STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                                                            </select>
                                                            {renderInlineControls(lead, 'status')}
                                                        </div>
                                                    ) : (
                                                        <div onDoubleClick={() => startInlineEdit(lead, 'status')} title="Double-click to edit">{getStatusBadge(lead.status)}</div>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-sm text-gray-700">
                                                    {isEditingCell(lead, 'lead_source') && inlineDraft ? (
                                                        <div className="space-y-1.5">
                                                            <select value={inlineDraft.lead_source} onChange={(e) => setInlineDraft((p) => (p ? { ...p, lead_source: e.target.value } : p))} className={inlineInputCls}>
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
                                                            className="p-1.5 rounded-md text-purple-500 hover:bg-purple-50 transition-colors disabled:opacity-40 disabled:pointer-events-none"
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
                </CardContent>
            </Card>

            {error && <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">{error}</div>}

            {showLeadModal && (
                <LeadModal
                    lead={editingLead}
                    onClose={() => {
                        setShowLeadModal(false);
                        setEditingLead(null);
                    }}
                    onSuccess={(saved) => {
                        const row = { ...saved, email: saved.email ?? '', status: saved.status ?? '' } as Lead;
                        setLeads((prev) => {
                            const exists = prev.some((item) => item.id === saved.id);
                            return exists ? prev.map((item) => (item.id === saved.id ? row : item)) : [row, ...prev];
                        });
                    }}
                />
            )}

            {showDeleteModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
                    onClick={() => !deleting && setShowDeleteModal(null)}
                >
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col p-6" onClick={(e) => e.stopPropagation()}>
                        <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mb-4">
                            <Trash2 className="w-6 h-6 text-red-600" />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Delete lead</h2>
                        <p className="text-sm text-gray-600 mb-6">
                            Are you sure you want to delete{' '}
                            <span className="font-semibold text-gray-900">
                                {`${showDeleteModal.first_name || ''} ${showDeleteModal.last_name || ''}`.trim() || 'this lead'}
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
