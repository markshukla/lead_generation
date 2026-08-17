'use client';

import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { BulkEmailRecipient, RecipientFilter } from '@/modules/bulk-email/types';
import { RecipientCard } from '@/modules/bulk-email/components/RecipientCard';
import { RecipientFilters } from '@/modules/bulk-email/components/RecipientFilters';
import { fieldClass, panelClass, panelHeaderClass } from '@/modules/bulk-email/components/shared';

type Props = {
    recipients: BulkEmailRecipient[];
    filteredRecipients: BulkEmailRecipient[];
    searchQuery: string;
    activeFilter: RecipientFilter;
    previewRecipientId: number | null;
    stats: {
        selected: number;
        ready: number;
        skipped: number;
    };
    onSearchChange: (value: string) => void;
    onFilterChange: (filter: RecipientFilter) => void;
    onSelectPreview: (id: number) => void;
    onToggleSelected: (id: number) => void;
    onRemove: (id: number) => void;
    onSelectAllVisible: () => void;
    filtersSlot?: ReactNode;
    variant?: 'email' | 'whatsapp';
};

export function RecipientPanel({
    recipients,
    filteredRecipients,
    searchQuery,
    activeFilter,
    previewRecipientId,
    stats,
    onSearchChange,
    onFilterChange,
    onSelectPreview,
    onToggleSelected,
    onRemove,
    onSelectAllVisible,
    filtersSlot,
    variant = 'email',
}: Props) {
    return (
        <section className={panelClass}>
            <div className={panelHeaderClass}>
                <div className="flex items-center justify-between gap-2">
                    <span>Recipients ({recipients.length})</span>
                    <button
                        type="button"
                        onClick={onSelectAllVisible}
                        className="text-xs font-medium text-purple-700 transition hover:underline"
                    >
                        Select all
                    </button>
                </div>
            </div>
            <div className="shrink-0 space-y-3 border-b border-gray-100 p-4">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search Candidate..."
                        className={`${fieldClass} pl-9`}
                    />
                </div>
                {filtersSlot ?? <RecipientFilters activeFilter={activeFilter} onChange={onFilterChange} />}
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                {filteredRecipients.length === 0 ? (
                    <p className="px-2 py-6 text-center text-sm text-gray-500">No recipients match your filters.</p>
                ) : (
                    filteredRecipients.map((recipient) => (
                        <RecipientCard
                            key={recipient.id}
                            recipient={recipient}
                            active={recipient.id === previewRecipientId}
                            variant={variant}
                            onSelectPreview={() => onSelectPreview(recipient.id)}
                            onToggleSelected={() => onToggleSelected(recipient.id)}
                            onRemove={() => onRemove(recipient.id)}
                        />
                    ))
                )}
            </div>
            <div className="shrink-0 border-t border-gray-100 bg-gray-50/80 px-4 py-3 text-xs text-gray-600">
                Selected: <strong className="text-gray-900">{stats.selected}</strong> · Ready:{' '}
                <strong className="text-emerald-700">{stats.ready}</strong> · Skipped:{' '}
                <strong className="text-gray-700">{stats.skipped}</strong>
            </div>
        </section>
    );
}
