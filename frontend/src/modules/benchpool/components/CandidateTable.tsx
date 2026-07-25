'use client';

import { memo } from 'react';
import { Users } from 'lucide-react';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { CandidateRow, type BenchPoolRowInlineEdit } from '@/modules/benchpool/components/CandidateRow';
import { EmptyState } from '@/modules/benchpool/components/EmptyState';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { TABLE_ACTIONS_HEAD_CLASS, TABLE_HEAD_CELL_CLASS } from '@/shared/table/tableStyles';
import { cn } from '@/lib/utils';

const COLUMNS = [
    { key: 'select', label: '', className: 'w-10' },
    { key: 'candidate', label: 'Candidate', className: 'min-w-[200px]' },
    { key: 'id', label: 'ID', className: 'min-w-[60px]' },
    { key: 'status', label: 'Status', className: 'min-w-[100px]' },
    { key: 'primary_email', label: 'Primary Email', className: 'min-w-[180px]' },
    { key: 'phone', label: 'Phone', className: 'min-w-[120px]' },
    { key: 'current_title', label: 'Current Title', className: 'min-w-[140px]' },
    { key: 'current_company', label: 'Current Company', className: 'min-w-[140px]' },
    { key: 'current_designation', label: 'Current Designation', className: 'min-w-[160px]' },
    { key: 'industry_designation', label: 'Industry Designation', className: 'min-w-[160px]' },
    { key: 'current_location', label: 'Current Location', className: 'min-w-[140px]' },
    { key: 'preferred_location', label: 'Preferred Location', className: 'min-w-[150px]' },
    { key: 'source', label: 'Source', className: 'min-w-[110px]' },
    { key: 'experience', label: 'Experience', className: 'min-w-[100px]' },
    { key: 'skills', label: 'Skills', className: 'min-w-[160px]' },
    { key: 'tags', label: 'Tags', className: 'min-w-[120px]' },
    { key: 'notice_period', label: 'Notice', className: 'min-w-[90px]' },
    { key: 'current_ctc', label: 'Current CTC', className: 'min-w-[110px]' },
    { key: 'expected_ctc', label: 'Expected CTC', className: 'min-w-[110px]' },
    { key: 'expected_joining', label: 'Expected Joining', className: 'min-w-[130px]' },
    { key: 'resume', label: 'Resume', className: 'min-w-[80px]' },
    { key: 'offer_letter', label: 'Offer Letter', className: 'min-w-[100px]' },
    { key: 'bulk_import_state', label: 'Bulk Import', className: 'min-w-[110px]' },
    { key: 'additional_information', label: 'Additional Info', className: 'min-w-[180px]' },
    { key: 'recruiter', label: 'Recruiter', className: 'min-w-[140px]' },
    { key: 'created_at', label: 'Created', className: 'min-w-[110px]' },
    { key: 'updated_at', label: 'Updated', className: 'min-w-[110px]' },
    { key: 'actions', label: 'Actions', className: TABLE_ACTIONS_HEAD_CLASS },
] as const;

export const CandidateTable = memo(function CandidateTable({
    candidates,
    selectedIds,
    contactCandidateId,
    onToggleSelect,
    onToggleSelectAll,
    allSelected,
    someSelected,
    onRowClick,
    inlineEdit,
    onContact,
    onEdit,
    onDelete,
    onAdd,
    hasFilters,
    onResumeUnavailable,
    embedded = false,
    className,
}: {
    candidates: BenchPoolCandidate[];
    selectedIds: Set<number>;
    contactCandidateId?: number | string | null;
    onToggleSelect: (id: number, checked: boolean) => void;
    onToggleSelectAll: (checked: boolean) => void;
    allSelected: boolean;
    someSelected: boolean;
    onRowClick: (candidate: BenchPoolCandidate) => void;
    inlineEdit: BenchPoolRowInlineEdit;
    onContact: (candidate: BenchPoolCandidate) => void;
    onEdit: (candidate: BenchPoolCandidate) => void;
    onDelete: (candidate: BenchPoolCandidate) => void;
    onAdd: () => void;
    hasFilters: boolean;
    onResumeUnavailable?: (message: string) => void;
    /** When true, render inside a parent card (no outer border/radius). */
    embedded?: boolean;
    className?: string;
}) {
    if (candidates.length === 0) {
        return (
            <EmptyState
                icon={Users}
                title={hasFilters ? 'No search results' : 'No candidates yet'}
                description={
                    hasFilters
                        ? 'Try adjusting your search or filters to find bench pool candidates.'
                        : 'Add your first bench pool candidate to start building your talent pool.'
                }
                action={
                    !hasFilters ? (
                        <button
                            type="button"
                            onClick={onAdd}
                            className="rounded-lg bg-[#7C3AED] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#6D28D9]"
                        >
                            Add Candidate
                        </button>
                    ) : undefined
                }
            />
        );
    }

    const tableContent = (
                <Table className="min-w-max divide-y-0">
                    <TableHeader className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                        <TableRow className="hover:bg-transparent">
                            {COLUMNS.map((col) => (
                                <TableHead
                                    key={col.key}
                                    className={cn(
                                        TABLE_HEAD_CELL_CLASS,
                                        'border-b border-gray-100',
                                        col.className,
                                    )}
                                >
                                    {col.key === 'select' ? (
                                        <input
                                            type="checkbox"
                                            checked={allSelected}
                                            ref={(el) => {
                                                if (el) el.indeterminate = someSelected && !allSelected;
                                            }}
                                            onChange={(e) => onToggleSelectAll(e.target.checked)}
                                            aria-label="Select all candidates on this page"
                                            className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                                        />
                                    ) : (
                                        col.label
                                    )}
                                </TableHead>
                            ))}
                        </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-gray-50">
                        {candidates.map((candidate) => {
                            const id = Number(candidate.id);
                            return (
                                <CandidateRow
                                    key={String(candidate.id)}
                                    candidate={candidate}
                                    selected={selectedIds.has(id)}
                                    contactActive={
                                        contactCandidateId != null &&
                                        String(contactCandidateId) === String(candidate.id)
                                    }
                                    inlineEdit={inlineEdit}
                                    onSelect={(checked) => onToggleSelect(id, checked)}
                                    onClick={() => onRowClick(candidate)}
                                    onContact={() => onContact(candidate)}
                                    onEdit={() => onEdit(candidate)}
                                    onDelete={() => onDelete(candidate)}
                                    onResumeUnavailable={onResumeUnavailable}
                                />
                            );
                        })}
                    </TableBody>
                </Table>
    );

    if (embedded) {
        return (
            <div className={cn('min-h-0 flex-1 overflow-auto', className)}>
                {tableContent}
            </div>
        );
    }

    return (
        <div className={cn('overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm', className)}>
            <div className="max-h-[calc(100vh-22rem)] overflow-auto">{tableContent}</div>
        </div>
    );
});
