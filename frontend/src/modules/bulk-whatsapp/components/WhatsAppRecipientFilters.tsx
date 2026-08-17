'use client';

import type { RecipientFilter } from '@/modules/bulk-email/types';

const FILTERS: { id: RecipientFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'ready', label: 'Ready' },
    { id: 'missing_phone', label: 'Missing Phone' },
    { id: 'duplicate', label: 'Duplicate' },
    { id: 'invalid_phone', label: 'Invalid Phone' },
    { id: 'skipped', label: 'Skipped' },
    { id: 'selected', label: 'Selected' },
];

type Props = {
    activeFilter: RecipientFilter;
    onChange: (filter: RecipientFilter) => void;
};

export function WhatsAppRecipientFilters({ activeFilter, onChange }: Props) {
    return (
        <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((filter) => {
                const active = activeFilter === filter.id;
                return (
                    <button
                        key={filter.id}
                        type="button"
                        onClick={() => onChange(filter.id)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            active
                                ? 'border-purple-200 bg-purple-50 text-purple-700'
                                : 'border-gray-200 bg-white text-gray-600 hover:border-purple-200 hover:text-purple-700'
                        }`}
                    >
                        {filter.label}
                    </button>
                );
            })}
        </div>
    );
}
