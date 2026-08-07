'use client';

import { FileText, Loader2, Paperclip, RefreshCw, Save, Send, XCircle } from 'lucide-react';
import type { CampaignStats } from '@/modules/bulk-email/types';

type Props = {
    stats: CampaignStats;
    onSaveDraft: () => void;
    onSendEmails: () => void;
    onCancelBatch?: () => void;
    isSending?: boolean;
    canCancel?: boolean;
    sendProgress?: { sent: number; failed: number; skipped: number } | null;
    showReport?: boolean;
    failedCount?: number;
    onViewReport?: () => void;
    onRetryFailed?: () => void;
    isRetrying?: boolean;
    sendLabel?: string;
};

export function FooterActions({
    stats,
    onSaveDraft,
    onSendEmails,
    onCancelBatch,
    isSending = false,
    canCancel = false,
    sendProgress = null,
    showReport = false,
    failedCount = 0,
    onViewReport,
    onRetryFailed,
    isRetrying = false,
    sendLabel = 'Send Emails',
}: Props) {
    return (
        <footer className="shrink-0 border-t border-gray-200 bg-white/95 px-6 py-3 shadow-[0_-4px_24px_rgba(0,0,0,0.06)] backdrop-blur-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-gray-600">
                    <span>
                        Selected: <strong className="text-gray-900">{stats.selected}</strong>
                    </span>
                    <span>
                        Ready: <strong className="text-emerald-700">{stats.ready}</strong>
                    </span>
                    <span>
                        Skipped: <strong className="text-gray-700">{stats.skipped}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5 text-gray-400" />
                        Attachments: <strong className="text-gray-900">{stats.attachments}</strong>
                        <span className="text-gray-400">
                            ({stats.totalAttachmentSizeMb} / {stats.maxTotalAttachmentSizeMb || stats.totalAttachmentSizeMb} MB)
                        </span>
                    </span>
                    {sendProgress ? (
                        <span>
                            Sent: <strong className="text-emerald-700">{sendProgress.sent}</strong>
                            {' · '}
                            Failed: <strong className="text-rose-700">{sendProgress.failed}</strong>
                            {' · '}
                            Skipped: <strong className="text-gray-700">{sendProgress.skipped}</strong>
                        </span>
                    ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {showReport && onViewReport ? (
                        <button
                            type="button"
                            onClick={onViewReport}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                        >
                            <FileText className="h-3.5 w-3.5" />
                            View Report
                        </button>
                    ) : null}
                    {failedCount > 0 && onRetryFailed ? (
                        <button
                            type="button"
                            onClick={onRetryFailed}
                            disabled={isRetrying || isSending}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            <RefreshCw className="h-3.5 w-3.5" />
                            {isRetrying ? 'Retrying…' : `Retry Failed (${failedCount})`}
                        </button>
                    ) : null}
                    <button
                        type="button"
                        onClick={onSaveDraft}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                    >
                        <Save className="h-3.5 w-3.5" />
                        Save Draft
                    </button>
                    {canCancel && onCancelBatch ? (
                        <button
                            type="button"
                            onClick={onCancelBatch}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-amber-700 transition hover:bg-amber-50"
                        >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel Batch
                        </button>
                    ) : null}
                    <button
                        type="button"
                        onClick={onSendEmails}
                        disabled={isSending || isRetrying}
                        aria-busy={isSending}
                        className="inline-flex min-w-[7.5rem] items-center justify-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {isSending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {isSending ? 'Sending...' : sendLabel}
                    </button>
                </div>
            </div>
        </footer>
    );
}
