'use client';

import { AlertTriangle, Check, FileText, Mail, Phone, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InstantHoverTooltip } from '@/components/ui/InstantHoverTooltip';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';
import { STATUS_LABELS, STATUS_STYLES } from '@/modules/bulk-email/components/shared';
import { DuplicatePhoneTooltipContent } from '@/modules/bulk-whatsapp/components/DuplicatePhoneTooltip';

type Props = {
    recipient: BulkEmailRecipient;
    active: boolean;
    variant?: 'email' | 'whatsapp';
    onSelectPreview: () => void;
    onToggleSelected: () => void;
    onRemove: () => void;
};

function initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
}

export function RecipientCard({
    recipient,
    active,
    variant = 'email',
    onSelectPreview,
    onToggleSelected,
    onRemove,
}: Props) {
    const isWhatsApp = variant === 'whatsapp';
    const phoneValid = recipient.status === 'ready' || recipient.status === 'duplicate';
    const showMissingIcon =
        recipient.status === 'missing_email' || recipient.status === 'missing_phone';
    const StatusIcon = isWhatsApp ? Phone : Mail;
    const showDuplicateTooltip =
        isWhatsApp && recipient.status === 'duplicate' && recipient.duplicate_of != null;

    const statusBadge = (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium',
                STATUS_STYLES[recipient.status],
            )}
        >
            {showMissingIcon ? (
                <AlertTriangle className="h-3 w-3" />
            ) : (
                <StatusIcon className="h-3 w-3" />
            )}
            {STATUS_LABELS[recipient.status]}
        </span>
    );

    return (
        <div
            className={cn(
                'group rounded-xl border bg-white p-3 shadow-sm transition hover:-translate-y-px hover:shadow-md',
                active ? 'border-purple-300 ring-2 ring-purple-100' : 'border-gray-200',
            )}
        >
            <div className="flex items-start gap-2.5">
                <input
                    type="checkbox"
                    checked={recipient.selected}
                    onChange={onToggleSelected}
                    className="mt-1 h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                    aria-label={`Select ${recipient.full_name}`}
                />
                <button
                    type="button"
                    onClick={onSelectPreview}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-purple-100 text-sm font-bold text-purple-700">
                        {initials(recipient.full_name)}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-gray-900">{recipient.full_name}</p>
                        <p className="truncate text-xs text-gray-600">{recipient.job_title}</p>
                        <p className="truncate text-xs text-gray-500">{recipient.company_name}</p>
                        <p className="mt-1 truncate text-xs text-gray-500">{recipient.email || 'No email'}</p>
                        {recipient.phone ? (
                            <p className="truncate text-xs text-gray-500">{recipient.phone}</p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {recipient.resume_attached ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-gray-50 px-2 py-0.5 text-[10px] font-medium text-gray-600">
                                    <FileText className="h-3 w-3" /> Resume
                                </span>
                            ) : null}
                            {!isWhatsApp && recipient.email_valid ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                    <Check className="h-3 w-3" /> Email Valid
                                </span>
                            ) : null}
                            {isWhatsApp && phoneValid ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                    <Check className="h-3 w-3" /> Phone Valid
                                </span>
                            ) : null}
                            {recipient.shortlisted ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                                    Shortlisted
                                </span>
                            ) : null}
                            {showDuplicateTooltip ? (
                                <InstantHoverTooltip
                                    content={
                                        <DuplicatePhoneTooltipContent
                                            match={recipient.duplicate_of!}
                                            phone={recipient.phone}
                                        />
                                    }
                                >
                                    <span
                                        className="inline-flex"
                                        onClick={(event) => event.stopPropagation()}
                                        onKeyDown={(event) => event.stopPropagation()}
                                    >
                                        {statusBadge}
                                    </span>
                                </InstantHoverTooltip>
                            ) : (
                                statusBadge
                            )}
                        </div>
                    </div>
                </button>
                <button
                    type="button"
                    onClick={onRemove}
                    className="rounded-lg p-1 text-gray-400 opacity-0 transition hover:bg-gray-100 hover:text-gray-600 group-hover:opacity-100"
                    aria-label={`Remove ${recipient.full_name}`}
                >
                    <X className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
}
