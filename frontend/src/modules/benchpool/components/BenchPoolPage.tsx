'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import { benchpoolKeys } from '@/modules/benchpool/queryKeys';
import { useBenchPoolFilters } from '@/modules/benchpool/hooks/useBenchPoolFilters';
import { BenchPoolHeader } from '@/modules/benchpool/components/BenchPoolHeader';
import { BenchPoolStats } from '@/modules/benchpool/components/BenchPoolStats';
import { BenchPoolFilters } from '@/modules/benchpool/components/BenchPoolFilters';
import { CandidateTable } from '@/modules/benchpool/components/CandidateTable';
import { CandidateDrawer } from '@/modules/benchpool/components/CandidateDrawer';
import { ContactBenchPoolPanel } from '@/modules/benchpool/components/ContactBenchPoolPanel';
import { BenchPoolFormModal } from '@/modules/benchpool/components/BenchPoolFormModal';
import { BulkToolbar } from '@/modules/benchpool/components/BulkToolbar';
import { ResumePreviewModal } from '@/modules/candidates/components/ResumePreviewModal';
import {
    BenchPoolFiltersSkeleton,
    BenchPoolStatsSkeleton,
    BenchPoolTableSkeleton,
} from '@/modules/benchpool/components/LoadingSkeleton';
import { ErrorState } from '@/modules/benchpool/components/ErrorState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TablePagination } from '@/components/ui/TablePagination';
import { DEFAULT_TABLE_PAGE_SIZE } from '@/lib/paginationUtils';
import { getApiError } from '@/lib/apiUtils';
import { downloadBenchPoolResumes } from '@/modules/benchpool/utils/resumeDownload';
import { resumeFilename } from '@/modules/benchpool/utils/formatters';
import { resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import { cn } from '@/lib/utils';
import { useInlineFieldEdit } from '@/shared/inlineEdit/useInlineFieldEdit';
import {
    buildBenchPoolInlineDraft,
    buildBenchPoolInlinePayload,
} from '@/modules/benchpool/inlineEdit/benchpoolInlineEdit';
import { usePatchBenchPoolCandidate } from '@/modules/benchpool/hooks/usePatchBenchPoolCandidate';

export function BenchPoolPage() {
    const queryClient = useQueryClient();
    const [currentPage, setCurrentPage] = useState(1);
    const PAGE_SIZE = DEFAULT_TABLE_PAGE_SIZE;

    const filters = useBenchPoolFilters(currentPage, setCurrentPage);

    const {
        data: listData,
        isLoading,
        isFetching,
        isError,
        error,
        refetch,
    } = useQuery({
        queryKey: benchpoolKeys.list(filters.listParams),
        queryFn: async ({ signal }) => {
            const response = await benchpoolService.getCandidates(filters.listParams, { signal });
            let data: BenchPoolCandidate[] = [];
            let total = 0;
            if (Array.isArray(response)) {
                data = response;
                total = data.length;
            } else if (response && typeof response === 'object' && Array.isArray(response.results)) {
                data = response.results;
                total = response.count ?? data.length;
            }
            return { data, total };
        },
    });

    const candidates = useMemo(() => listData?.data ?? [], [listData?.data]);
    const totalCount = listData?.total ?? 0;

    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
    const [drawerCandidate, setDrawerCandidate] = useState<BenchPoolCandidate | null>(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [editingCandidate, setEditingCandidate] = useState<BenchPoolCandidate | null>(null);
    const [focusResumeOnForm, setFocusResumeOnForm] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<BenchPoolCandidate | null>(null);
    const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isDeletingResume, setIsDeletingResume] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);
    const [previewCandidate, setPreviewCandidate] = useState<BenchPoolCandidate | null>(null);
    const [contactCandidate, setContactCandidate] = useState<BenchPoolCandidate | null>(null);

    const { mutateAsync: patchBenchPoolCandidate } = usePatchBenchPoolCandidate();

    const inlineEdit = useInlineFieldEdit({
        buildDraft: buildBenchPoolInlineDraft,
        buildPayload: buildBenchPoolInlinePayload,
        onSave: async (id, payload) => {
            const updated = await patchBenchPoolCandidate({ id, data: payload });
            setDrawerCandidate((prev) => (prev?.id === updated.id ? updated : prev));
            setContactCandidate((prev) => (prev?.id === updated.id ? updated : prev));
        },
        onStartEdit: () => setContactCandidate(null),
    });

    const {
        inlineDraft,
        editingCell,
        startEdit,
        updateDraft,
        isEditing,
        handleInlineKeyDown,
        renderControls,
        cancelEdit,
    } = inlineEdit;

    const lastSync = useMemo(() => {
        if (!candidates.length) return null;
        return candidates.reduce<string | null>((latest, c) => {
            if (!c.updated_at) return latest;
            if (!latest || c.updated_at > latest) return c.updated_at;
            return latest;
        }, null);
    }, [candidates]);

    const invalidateList = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: benchpoolKeys.lists() });
    }, [queryClient]);

    const openAdd = useCallback(() => {
        setEditingCandidate(null);
        setFocusResumeOnForm(false);
        setFormOpen(true);
    }, []);

    const openEdit = useCallback((candidate: BenchPoolCandidate) => {
        cancelEdit();
        setContactCandidate(null);
        setEditingCandidate(candidate);
        setFocusResumeOnForm(false);
        setFormOpen(true);
    }, [cancelEdit]);

    const openContactPanel = useCallback((candidate: BenchPoolCandidate) => {
        setContactCandidate(candidate);
        setDrawerOpen(false);
        setDrawerCandidate(null);
    }, []);

    const openDrawer = useCallback((candidate: BenchPoolCandidate) => {
        setDrawerCandidate(candidate);
        setDrawerOpen(true);
    }, []);

    const closeDrawer = useCallback(() => {
        setDrawerOpen(false);
    }, []);

    const toggleSelect = useCallback((id: number, checked: boolean) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (checked) next.add(id);
            else next.delete(id);
            return next;
        });
    }, []);

    const toggleSelectAll = useCallback(
        (checked: boolean) => {
            if (!checked) {
                setSelectedIds(new Set());
                return;
            }
            setSelectedIds(new Set(candidates.map((c) => Number(c.id))));
        },
        [candidates],
    );

    const allSelected = candidates.length > 0 && candidates.every((c) => selectedIds.has(Number(c.id)));
    const someSelected = candidates.some((c) => selectedIds.has(Number(c.id)));

    const handleSaved = useCallback(
        (saved: BenchPoolCandidate) => {
            invalidateList();
            void queryClient.invalidateQueries({ queryKey: benchpoolKeys.detail(saved.id) });
            setDrawerCandidate((prev) => (prev?.id === saved.id ? saved : prev));
            setContactCandidate((prev) => (prev?.id === saved.id ? saved : prev));
            toast.success(editingCandidate ? 'Candidate updated' : 'Candidate added');
        },
        [editingCandidate, invalidateList, queryClient],
    );

    const handleDelete = useCallback(async (candidate: BenchPoolCandidate) => {
        setIsDeleting(true);
        try {
            await benchpoolService.deleteCandidate(candidate.id);
            invalidateList();
            setSelectedIds((prev) => {
                const next = new Set(prev);
                next.delete(Number(candidate.id));
                return next;
            });
            if (drawerCandidate?.id === candidate.id) {
                setDrawerOpen(false);
                setDrawerCandidate(null);
            }
            if (contactCandidate?.id === candidate.id) {
                setContactCandidate(null);
            }
            toast.success('Candidate deleted');
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to delete candidate');
        } finally {
            setIsDeleting(false);
            setDeleteTarget(null);
        }
    }, [contactCandidate?.id, drawerCandidate?.id, invalidateList]);

    const handleBulkDelete = useCallback(async () => {
        setIsDeleting(true);
        try {
            await Promise.all(Array.from(selectedIds).map((id) => benchpoolService.deleteCandidate(id)));
            invalidateList();
            setSelectedIds(new Set());
            toast.success('Selected candidates deleted');
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to delete selected candidates');
        } finally {
            setIsDeleting(false);
            setBulkDeleteOpen(false);
        }
    }, [invalidateList, selectedIds]);

    const handleDeleteResume = useCallback(
        async (candidate: BenchPoolCandidate) => {
            setIsDeletingResume(true);
            try {
                const updated = await benchpoolService.deleteResume(candidate.id);
                invalidateList();
                void queryClient.invalidateQueries({ queryKey: benchpoolKeys.detail(candidate.id) });
                setDrawerCandidate((prev) => (prev?.id === candidate.id ? updated : prev));
                toast.success('Resume deleted');
            } catch (err) {
                toast.error(getApiError(err) || 'Failed to delete resume');
            } finally {
                setIsDeletingResume(false);
            }
        },
        [invalidateList, queryClient],
    );

    const handleDownloadResumes = useCallback(async () => {
        if (selectedIds.size === 0) return;
        setIsDownloading(true);
        try {
            await downloadBenchPoolResumes(selectedIds);
            toast.success('Resumes downloaded');
        } catch (err) {
            toast.error(getApiError(err) || 'Failed to download resumes');
        } finally {
            setIsDownloading(false);
        }
    }, [selectedIds]);

    const stickyRef = useRef<HTMLDivElement>(null);

    const filtersSection = isLoading ? (
        <BenchPoolFiltersSkeleton />
    ) : (
        <BenchPoolFilters
            searchDraft={filters.searchDraft}
            onSearchDraftChange={filters.setSearchDraft}
            onSearchSubmit={filters.applySearch}
            statusFilter={filters.statusFilter}
            onStatusChange={filters.setStatusFilter}
            sourceFilter={filters.sourceFilter}
            onSourceChange={filters.setSourceFilter}
            skillFilter={filters.skillFilter}
            onSkillChange={filters.setSkillFilter}
            ordering={filters.ordering}
            onOrderingChange={filters.setOrdering}
            filtersOpen={filters.filtersOpen}
            onFiltersOpenChange={filters.setFiltersOpen}
            filterChips={filters.filterChips}
            activeFilterCount={filters.activeFilterCount}
            onRemoveChip={filters.removeFilterChip}
            onClearAll={filters.clearAllFilters}
        />
    );

    return (
        <div className="flex h-full min-h-0 max-h-full w-full flex-col overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden gap-5 pb-6">
            <BenchPoolHeader
                totalCount={totalCount}
                lastSync={lastSync}
                onRefresh={() => void refetch()}
                onAdd={openAdd}
                isRefreshing={isFetching && !isLoading}
            />

            {isLoading ? (
                <BenchPoolStatsSkeleton />
            ) : (
                <BenchPoolStats candidates={candidates} totalCount={totalCount} />
            )}

            {/* Card + contact drawer: same top, same height (flex stretch) — matches Candidates layout */}
            <div className="flex min-h-0 flex-1 items-stretch gap-0 transition-[gap] duration-300">
                <div
                    className={cn(
                        'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border border-gray-100 bg-white shadow-sm',
                        contactCandidate ? 'rounded-l-2xl rounded-r-none border-r-0' : 'rounded-2xl',
                    )}
                >
                    <div
                        ref={stickyRef}
                        className="shrink-0 space-y-3 border-b border-gray-100 px-4 py-3"
                    >
                        {filtersSection}

                        <BulkToolbar
                            selectedCount={selectedIds.size}
                            onDelete={() => setBulkDeleteOpen(true)}
                            onDownloadResumes={() => void handleDownloadResumes()}
                            isDownloading={isDownloading}
                        />
                    </div>

                    {isLoading ? (
                        <BenchPoolTableSkeleton />
                    ) : isError ? (
                        <ErrorState
                            message={getApiError(error) || 'Failed to load bench pool candidates.'}
                            onRetry={() => void refetch()}
                        />
                    ) : (
                        <>
                            <CandidateTable
                                embedded
                                candidates={candidates}
                                selectedIds={selectedIds}
                                contactCandidateId={contactCandidate?.id ?? null}
                                onToggleSelect={toggleSelect}
                                onToggleSelectAll={toggleSelectAll}
                                allSelected={allSelected}
                                someSelected={someSelected}
                                onRowClick={openDrawer}
                                inlineEdit={{
                                    inlineDraft,
                                    editingCell,
                                    startEdit,
                                    updateDraft,
                                    isEditing,
                                    handleInlineKeyDown,
                                    renderControls,
                                }}
                                onContact={openContactPanel}
                                onEdit={openEdit}
                                onDelete={setDeleteTarget}
                                onAdd={openAdd}
                                hasFilters={filters.activeFilterCount > 0}
                                onResumeUnavailable={(msg) => toast.error(msg)}
                            />
                            <TablePagination
                                currentPage={currentPage}
                                totalCount={totalCount}
                                pageSize={PAGE_SIZE}
                                onPageChange={setCurrentPage}
                                entityLabel="candidates"
                                isLoading={isLoading}
                                isFetching={isFetching}
                                className="shrink-0 border-t border-gray-100 bg-white"
                            />
                        </>
                    )}
                </div>

                {contactCandidate ? (
                    <ContactBenchPoolPanel
                        key={String(contactCandidate.id)}
                        candidate={contactCandidate}
                        initialTab="email"
                        onClose={() => setContactCandidate(null)}
                        onViewCandidate={() => openEdit(contactCandidate)}
                    />
                ) : null}
            </div>
            </div>

            <CandidateDrawer
                candidate={drawerCandidate}
                open={drawerOpen}
                onClose={closeDrawer}
                onEdit={openEdit}
                onPreviewResume={setPreviewCandidate}
                onReplaceResume={(c) => {
                    setEditingCandidate(c);
                    setFocusResumeOnForm(true);
                    setFormOpen(true);
                }}
                onDeleteResume={handleDeleteResume}
                isDeletingResume={isDeletingResume}
            />

            <BenchPoolFormModal
                open={formOpen}
                editing={editingCandidate}
                focusResume={focusResumeOnForm}
                onClose={() => {
                    setFormOpen(false);
                    setEditingCandidate(null);
                    setFocusResumeOnForm(false);
                }}
                onSaved={handleSaved}
            />

            <ResumePreviewModal
                open={Boolean(previewCandidate)}
                title={resumeFilename(previewCandidate?.resume) ?? 'Resume'}
                subtitle={previewCandidate?.full_name ?? ''}
                savedHref={previewCandidate?.resume}
                previewFetchHref={
                    previewCandidate
                        ? resolveMediaUrl(benchpoolService.resumeFileUrl(previewCandidate.id)) ?? undefined
                        : undefined
                }
                onClose={() => setPreviewCandidate(null)}
            />

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                title="Delete candidate"
                message={`Are you sure you want to delete ${deleteTarget?.full_name ?? 'this candidate'}? This action cannot be undone.`}
                confirmLabel="Delete"
                confirmVariant="danger"
                confirmDisabled={isDeleting}
                cancelDisabled={isDeleting}
                onConfirm={() => deleteTarget && void handleDelete(deleteTarget)}
                onCancel={() => setDeleteTarget(null)}
            />

            <ConfirmDialog
                open={bulkDeleteOpen}
                title="Delete selected candidates"
                message={`Delete ${selectedIds.size} selected candidate${selectedIds.size === 1 ? '' : 's'}? This action cannot be undone.`}
                confirmLabel="Delete all"
                confirmVariant="danger"
                confirmDisabled={isDeleting}
                cancelDisabled={isDeleting}
                onConfirm={() => void handleBulkDelete()}
                onCancel={() => setBulkDeleteOpen(false)}
            />
        </div>
    );
}
