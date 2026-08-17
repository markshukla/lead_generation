import type { RecipientStatus } from '@/modules/bulk-email/types';

export const STATUS_STYLES: Record<RecipientStatus, string> = {
    ready: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    missing_email: 'bg-amber-50 text-amber-800 border-amber-200',
    invalid_email: 'bg-rose-50 text-rose-700 border-rose-200',
    missing_phone: 'bg-amber-50 text-amber-800 border-amber-200',
    invalid_phone: 'bg-rose-50 text-rose-700 border-rose-200',
    duplicate: 'bg-orange-50 text-orange-700 border-orange-200',
    skipped: 'bg-gray-100 text-gray-600 border-gray-200',
};

export const STATUS_LABELS: Record<RecipientStatus, string> = {
    ready: 'Ready',
    missing_email: 'Missing Email',
    invalid_email: 'Invalid Email',
    missing_phone: 'Missing Phone',
    invalid_phone: 'Invalid Phone',
    duplicate: 'Duplicate',
    skipped: 'Skipped',
};

export const fieldClass =
    'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[13px] text-gray-900 placeholder:text-gray-400 transition focus:border-purple-300 focus:outline-none focus:ring-2 focus:ring-purple-400/20';

export const labelClass =
    'mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-gray-500';

export const panelClass =
    'flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]';

export const panelHeaderClass =
    'shrink-0 border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900';

export const workspaceShellClass = 'flex h-full min-h-0 flex-col overflow-hidden';
