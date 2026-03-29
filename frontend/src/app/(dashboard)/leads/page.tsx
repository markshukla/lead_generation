'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Search, Filter, Download, MoreVertical } from 'lucide-react';
import { leadsService, type LeadListItem } from '@/modules/leads/services/leadsService';
import { getApiError } from '@/lib/apiUtils';

/** Display row — API uses LeadListItem; we normalize missing strings for the table */
type Lead = LeadListItem & { email: string; status: string };

const STATUS_FILTERS = ['All Status', 'New', 'Contacted', 'Active', 'Dormant', 'Blocked'];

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

    if (status === 'active') {
        return <Badge variant="success">{label}</Badge>;
    }
    if (status === 'blocked') {
        return <Badge variant="error">{label}</Badge>;
    }
    if (status === 'new' || status === 'contacted') {
        return <Badge variant="info">{label}</Badge>;
    }
    return <Badge variant="default">{label}</Badge>;
};

export default function LeadsPage() {
    const [leads, setLeads] = useState<Lead[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('All Status');
    const [error, setError] = useState('');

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

    return (
        <div className="flex flex-col gap-6">
            {/* Page Header */}
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#31115F]">
                        Leads
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">
                        Track and manage all your client contacts.
                    </p>
                </div>
                <div className="flex gap-3">
                    <Button variant="outline" className="gap-2">
                        <Download className="h-4 w-4" />
                        Export
                    </Button>
                    <Button variant="primary" className="gap-2">
                        Add New Lead
                    </Button>
                </div>
            </div>

            {/* Metric Cards (driven by live data) */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardContent className="p-5">
                        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                            Total Leads
                        </p>
                        <p className="mt-2 text-2xl font-semibold text-gray-900">
                            {isLoading ? '—' : totalLeads}
                        </p>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="p-5">
                        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                            New Contacts
                        </p>
                        <p className="mt-2 text-2xl font-semibold text-gray-900">
                            {isLoading ? '—' : newLeads}
                        </p>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="p-5">
                        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                            Active Leads
                        </p>
                        <p className="mt-2 text-2xl font-semibold text-gray-900">
                            {isLoading ? '—' : activeLeads}
                        </p>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="p-5">
                        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                            Blocked / Spam
                        </p>
                        <p className="mt-2 text-2xl font-semibold text-gray-900">
                            {isLoading ? '—' : blockedLeads}
                        </p>
                    </CardContent>
                </Card>
            </div>

            {/* Main Table Card */}
            <Card>
                <CardContent className="p-0">
                    {/* Toolbar */}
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
                                    {STATUS_FILTERS.map((s) => (
                                        <option key={s}>{s}</option>
                                    ))}
                                </select>
                                <Filter className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                            </div>
                        </div>
                    </div>

                    {/* Table */}
                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Lead</TableHead>
                                    <TableHead>Company</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead>Source</TableHead>
                                    <TableHead>Created</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {isLoading ? (
                                        Array.from({ length: 5 }).map((_, i) => (
                                            <TableRow key={i}>
                                                {Array.from({ length: 6 }).map((__, j) => (
                                                    <TableCell key={j}>
                                                        <div
                                                            className="h-4 bg-gray-100 rounded animate-pulse"
                                                            style={{ width: j === 0 ? '140px' : '80px' }}
                                                        />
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
                                        const fullName = `${lead.first_name} ${lead.last_name || ''}`.trim();
                                        return (
                                            <TableRow key={lead.id}>
                                                <TableCell>
                                                    <div className="font-medium text-gray-900">
                                                        {fullName}
                                                    </div>
                                                    <div className="text-xs text-gray-500">
                                                        {lead.email}
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="text-sm text-gray-900">
                                                        {lead.company_name || '—'}
                                                    </div>
                                                    <div className="text-xs text-gray-500">
                                                        {lead.role || ''}
                                                    </div>
                                                </TableCell>
                                                <TableCell>{getStatusBadge(lead.status)}</TableCell>
                                                <TableCell className="text-sm text-gray-700">
                                                    {lead.lead_source || '—'}
                                                </TableCell>
                                                <TableCell className="text-sm text-gray-500">
                                                    {lead.created_at
                                                        ? new Date(lead.created_at).toLocaleDateString()
                                                        : '—'}
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-8 w-8 p-0 text-gray-400 hover:text-gray-700"
                                                    >
                                                        <MoreVertical className="h-4 w-4" />
                                                    </Button>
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

            {error && (
                <div className="p-3 rounded-lg border border-red-100 bg-red-50 text-sm text-red-700">
                    {error}
                </div>
            )}
        </div>
    );
}
