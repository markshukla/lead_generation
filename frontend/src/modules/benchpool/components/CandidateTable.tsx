'use client';

import { memo } from 'react';
import { Users } from 'lucide-react';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { CandidateRow } from '@/modules/benchpool/components/CandidateRow';
import { EmptyState } from '@/modules/benchpool/components/EmptyState';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { cn } from '@/lib/utils';

const COLUMNS = [
    { key: 'select', label: '', className: 'w-10' },
    { key: 'candidate', label: 'Candidate', className: 'min-w-[220px]' },
    { key: 'role', label: 'Role', className: 'hidden lg:table-cell' },
    { key: 'skills', label: 'Skills', className: 'hidden xl:table-cell' },
    { key: 'experience', label: 'Experience', className: 'hidden md:table-cell' },
    { key: 'location', label: 'Location', className: 'hidden lg:table-cell' },
    { key: 'availability', label: 'Notice', className: 'hidden xl:table-cell' },
    { key: 'email', label: 'Email', className: 'hidden 2xl:table-cell' },
    { key: 'phone', label: 'Phone', className: 'hidden 2xl:table-cell' },
    { key: 'resume', label: 'Resume', className: '' },
    { key: 'recruiter', label: 'Recruiter', className: 'hidden md:table-cell' },
    { key: 'updated', label: 'Updated', className: 'hidden sm:table-cell' },
    { key: 'actions', label: '', className: 'w-12' },
] as const;

export const CandidateTable = memo(function CandidateTable({
    candidates,
    selectedIds,
    onToggleSelect,
    onToggleSelectAll,
    allSelected,
    someSelected,
    onRowClick,
    onEdit,
    onDelete,
    onAdd,
    hasFilters,
    onResumeUnavailable,
    className,
}: {
    candidates: BenchPoolCandidate[];
    selectedIds: Set<number>;
    onToggleSelect: (id: number, checked: boolean) => void;
    onToggleSelectAll: (checked: boolean) => void;
    allSelected: boolean;
    someSelected: boolean;
    onRowClick: (candidate: BenchPoolCandidate) => void;
    onEdit: (candidate: BenchPoolCandidate) => void;
    onDelete: (candidate: BenchPoolCandidate) => void;
    onAdd: () => void;
    hasFilters: boolean;
    onResumeUnavailable?: (message: string) => void;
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

    return (
        <div className={cn('overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm', className)}>
            <div className="max-h-[calc(100vh-22rem)] overflow-auto">
                <Table className="divide-y-0">
                    <TableHeader className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur-sm">
                        <TableRow className="hover:bg-transparent">
                            {COLUMNS.map((col) => (
                                <TableHead
                                    key={col.key}
                                    className={cn(
                                        'border-b border-gray-100 px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500',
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
                                    onSelect={(checked) => onToggleSelect(id, checked)}
                                    onClick={() => onRowClick(candidate)}
                                    onEdit={() => onEdit(candidate)}
                                    onDelete={() => onDelete(candidate)}
                                    onResumeUnavailable={onResumeUnavailable}
                                />
                            );
                        })}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
});
