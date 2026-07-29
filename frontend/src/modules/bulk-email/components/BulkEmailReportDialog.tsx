'use client';

import { useCallback, useMemo, useState } from 'react';
import { Copy, Download, X } from 'lucide-react';
import { toast } from 'sonner';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import { cn } from '@/lib/utils';
import type { BulkEmailBatchDetail, BulkEmailRecipientResult } from '@/modules/bulk-email/services/bulkEmailService';
import { TABLE_HEADER_BG_CLASS, TABLE_HEADER_BORDER_CLASS } from '@/shared/table/tableStyles';

type Props = {
    open: boolean;
    batch: BulkEmailBatchDetail | null;
    onClose: () => void;
    onRetryFailed?: () => void;
    isRetrying?: boolean;
};

function statusLabel(status: string): string {
    switch (status) {
        case 'sent':
            return 'Sent';
        case 'failed':
            return 'Failed';
        case 'skipped':
            return 'Skipped';
        case 'sending':
            return 'Sending';
        case 'queued':
            return 'Queued';
        default:
            return status;
    }
}

function reasonForRecipient(row: BulkEmailRecipientResult): string {
    if (row.error_message?.trim()) return row.error_message.trim();
    if (row.skip_reason) return row.skip_reason.replaceAll('_', ' ').toLowerCase();
    return '—';
}

function buildReportRows(batch: BulkEmailBatchDetail): string[][] {
    const header = [
        'Candidate Name',
        'Email',
        'Coordinator Used',
        'Coordinator Email',
        'Status',
        'Reason',
        'Timestamp',
    ];
    const rows = batch.recipients.map((row) => [
        row.candidate_name || `Candidate ${row.candidate_id}`,
        row.resolved_to_email || '—',
        row.coordinator_name || '—',
        row.coordinator_email || '—',
        statusLabel(row.status),
        row.error_code ? `${reasonForRecipient(row)} (${row.error_code})` : reasonForRecipient(row),
        row.sent_at ? new Date(row.sent_at).toLocaleString() : '—',
    ]);
    return [header, ...rows];
}

function toCsv(rows: string[][]): string {
    return rows
        .map((row) =>
            row
                .map((cell) => {
                    const value = cell ?? '';
                    if (/[",\n]/.test(value)) {
                        return `"${value.replace(/"/g, '""')}"`;
                    }
                    return value;
                })
                .join(','),
        )
        .join('\n');
}

export function BulkEmailReportDialog({
    open,
    batch,
    onClose,
    onRetryFailed,
    isRetrying = false,
}: Props) {
    const [copied, setCopied] = useState(false);

    const failedCount = useMemo(
        () => batch?.recipients.filter((row) => row.status === 'failed').length ?? 0,
        [batch],
    );

    const reportRows = useMemo(() => (batch ? buildReportRows(batch) : []), [batch]);

    const handleCopy = useCallback(async () => {
        if (!batch) return;
        const text = reportRows.map((row) => row.join('\t')).join('\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            toast.success('Report copied to clipboard.');
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error('Unable to copy report.');
        }
    }, [batch, reportRows]);

    const handleDownload = useCallback(() => {
        if (!batch) return;
        const csv = toCsv(reportRows);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `bulk-email-report-batch-${batch.id}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        toast.success('Report downloaded.');
    }, [batch, reportRows]);

    if (!open || !batch) return null;

    const total = batch.total_count ?? batch.total ?? batch.recipients.length;
    const sent = batch.sent_count ?? batch.sent ?? 0;
    const failed = batch.failed_count ?? batch.failed ?? 0;
    const skipped = batch.skipped_count ?? batch.skipped ?? 0;

    return (
        <ModalBackdrop onClose={onClose}>
            <div
                className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold text-gray-900">Bulk Email Report</h2>
                        <p className="mt-1 text-sm text-gray-500">
                            Batch #{batch.id} · {statusLabel(batch.status)} · {sent} sent, {failed}{' '}
                            failed, {skipped} skipped (of {total})
                            {batch.finished_at ? ` · Updated ${new Date(batch.finished_at).toLocaleString()}` : ''}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                        aria-label="Close report"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
                    {(batch.cc_addresses?.length || batch.bcc_addresses?.length) ? (
                        <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
                            <h3 className="text-sm font-semibold text-gray-900">Copy Recipients</h3>
                            <dl className="mt-2 space-y-1 text-sm text-gray-700">
                                <div className="flex gap-2">
                                    <dt className="w-28 shrink-0 font-medium text-gray-500">CC Recipients</dt>
                                    <dd>{batch.cc_addresses?.length ? batch.cc_addresses.join(', ') : '—'}</dd>
                                </div>
                                <div className="flex gap-2">
                                    <dt className="w-28 shrink-0 font-medium text-gray-500">BCC Recipients</dt>
                                    <dd>{batch.bcc_addresses?.length ? batch.bcc_addresses.join(', ') : '—'}</dd>
                                </div>
                            </dl>
                        </div>
                    ) : null}
                    {batch.custom_attachments && batch.custom_attachments.length > 0 ? (
                        <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
                            <h3 className="text-sm font-semibold text-gray-900">Batch Attachments</h3>
                            <ul className="mt-2 space-y-1 text-sm text-gray-700">
                                {batch.custom_attachments.map((attachment) => (
                                    <li key={attachment.id}>
                                        {attachment.filename} · {(attachment.size_bytes / (1024 * 1024)).toFixed(1)} MB
                                        {attachment.uploaded_at
                                            ? ` · Uploaded ${new Date(attachment.uploaded_at).toLocaleString()}`
                                            : ''}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : null}
                    <table className="w-full min-w-[960px] border-collapse text-left text-sm">
                        <thead className={TABLE_HEADER_BG_CLASS}>
                            <tr className={cn(TABLE_HEADER_BORDER_CLASS, 'text-xs font-semibold uppercase tracking-wide text-gray-500')}>
                                <th className="px-3 py-2">Candidate Name</th>
                                <th className="px-3 py-2">Email</th>
                                <th className="px-3 py-2">Coordinator Used</th>
                                <th className="px-3 py-2">Coordinator Email</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">Reason</th>
                                <th className="px-3 py-2">Attachments</th>
                                <th className="px-3 py-2">Timestamp</th>
                            </tr>
                        </thead>
                        <tbody>
                            {batch.recipients.map((row) => (
                                <tr key={row.id} className="border-b border-gray-100 last:border-0">
                                    <td className="px-3 py-2.5 font-medium text-gray-900">
                                        {row.candidate_name || `Candidate ${row.candidate_id}`}
                                    </td>
                                    <td className="px-3 py-2.5 text-gray-700">
                                        {row.resolved_to_email || '—'}
                                    </td>
                                    <td className="px-3 py-2.5 text-gray-700">
                                        {row.coordinator_name || '—'}
                                    </td>
                                    <td className="px-3 py-2.5 text-gray-700">
                                        {row.coordinator_email || '—'}
                                    </td>
                                    <td className="px-3 py-2.5">
                                        <span
                                            className={
                                                row.status === 'sent'
                                                    ? 'text-emerald-700'
                                                    : row.status === 'failed'
                                                      ? 'text-rose-700'
                                                      : row.status === 'skipped'
                                                        ? 'text-amber-700'
                                                        : 'text-gray-700'
                                            }
                                        >
                                            {statusLabel(row.status)}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2.5 text-gray-600">
                                        {reasonForRecipient(row)}
                                        {row.error_code ? (
                                            <div className="mt-1 text-[11px] text-gray-400">{row.error_code}</div>
                                        ) : null}
                                    </td>
                                    <td className="px-3 py-2.5 text-gray-600">
                                        {row.attachments_sent && row.attachments_sent.length > 0
                                            ? row.attachments_sent
                                                  .map(
                                                      (attachment) =>
                                                          `${attachment.filename} (${attachment.sent_status})`,
                                                  )
                                                  .join(', ')
                                            : '—'}
                                    </td>
                                    <td className="px-3 py-2.5 text-gray-600">
                                        {row.sent_at ? new Date(row.sent_at).toLocaleString() : '—'}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-5 py-4">
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                        >
                            <Copy className="h-3.5 w-3.5" />
                            {copied ? 'Copied' : 'Copy'}
                        </button>
                        <button
                            type="button"
                            onClick={handleDownload}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                        >
                            <Download className="h-3.5 w-3.5" />
                            Download CSV
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {failedCount > 0 && onRetryFailed ? (
                            <button
                                type="button"
                                onClick={onRetryFailed}
                                disabled={isRetrying}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-purple-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isRetrying ? 'Retrying…' : `Retry Failed (${failedCount})`}
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={onClose}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </ModalBackdrop>
    );
}
