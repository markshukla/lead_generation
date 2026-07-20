'use client';

import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import Link from 'next/link';
import { ArrowLeft, Mail } from 'lucide-react';
import { generateRequestKey } from '@/lib/generateRequestKey';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { BulkEmailReportDialog } from '@/modules/bulk-email/components/BulkEmailReportDialog';
import { ComposePanel } from '@/modules/bulk-email/components/ComposePanel';
import { EmailPreview } from '@/modules/bulk-email/components/EmailPreview';
import { FooterActions } from '@/modules/bulk-email/components/FooterActions';
import { RecipientPanel } from '@/modules/bulk-email/components/RecipientPanel';
import { ResizableLayout } from '@/modules/bulk-email/components/ResizableLayout';
import { useBulkEmail } from '@/modules/bulk-email/hooks/useBulkEmailCampaign';
import type { BulkEmailJobContext, BulkEmailRecipient, BulkEmailSource } from '@/modules/bulk-email/types';
import { resolveMergePayload, resolveRecipientCoordinatorId } from '@/modules/bulk-email/utils/campaignUtils';
import { validateEmailAddressList } from '@/modules/bulk-email/utils/bulkEmailAddressValidation';
import {
    clearActiveBulkEmailBatchId,
    loadActiveBulkEmailBatchId,
    saveBulkEmailDraft,
    storeActiveBulkEmailBatchId,
} from '@/modules/bulk-email/utils/navigation';
import {
    buildBulkEmailGraphErrorToast,
    buildBulkEmailNetworkErrorToast,
    buildBulkEmailOutcomeToast,
    isGraphRelatedApiError,
} from '@/modules/bulk-email/utils/bulkEmailNotifications';
import {
    cancelBulkEmailBatch,
    extractBulkEmailApiError,
    fetchBulkEmailBatch,
    getApiError,
    isBulkEmailNetworkError,
    pollBulkEmailBatch,
    previewBulkEmail,
    retryBulkEmailBatch,
    sendBulkEmail,
    type BulkEmailBatchDetail,
    type BulkEmailPreviewResult,
} from '@/modules/bulk-email/services/bulkEmailService';

type BulkEmailPageProps = {
    modal?: boolean;
    onHeaderPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
    isDragging?: boolean;
    recipients?: BulkEmailRecipient[];
    jobContext?: BulkEmailJobContext | null;
    source?: BulkEmailSource;
    onDirtyChange?: (isDirty: boolean) => void;
};

export function BulkEmailPage({
    modal = false,
    onHeaderPointerDown,
    isDragging = false,
    recipients,
    jobContext = null,
    source = 'standalone',
    onDirtyChange,
}: BulkEmailPageProps) {
    const campaign = useBulkEmail({ recipients, jobContext, source });
    const { restoreDraft, commitBaseline, isDirty } = campaign;
    const [isRetrying, setIsRetrying] = useState(false);
    const [preview, setPreview] = useState<BulkEmailPreviewResult | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const sendInFlightRef = useRef(false);
    const activePollControllerRef = useRef<AbortController | null>(null);

    const showOutcomeToast = useCallback(
        (batch: BulkEmailBatchDetail) => {
            const payload = buildBulkEmailOutcomeToast(batch, () => campaign.setReportOpen(true));
            const toastFn =
                payload.type === 'success'
                    ? toast.success
                    : payload.type === 'warning'
                      ? toast.warning
                      : payload.type === 'error'
                        ? toast.error
                        : toast.message;

            if (payload.action) {
                toastFn(payload.message, {
                    description: payload.description,
                    action: {
                        label: payload.action.label,
                        onClick: payload.action.onClick,
                    },
                });
            } else if (payload.description) {
                toastFn(payload.message, { description: payload.description });
            } else {
                toastFn(payload.message);
            }
        },
        [campaign],
    );

    const applyBatchResult = useCallback(
        (batch: BulkEmailBatchDetail) => {
            campaign.setLastBatchResult(batch);
            campaign.setSendProgress({
                sent: batch.sent_count ?? batch.sent ?? 0,
                failed: batch.failed_count ?? batch.failed ?? 0,
                skipped: batch.skipped_count ?? batch.skipped ?? 0,
            });
            if (['completed', 'partial', 'failed', 'cancelled'].includes(batch.status)) {
                clearActiveBulkEmailBatchId();
            }
            showOutcomeToast(batch);
            if (batch.status === 'partial' || batch.status === 'failed') {
                campaign.setReportOpen(true);
            }
        },
        [campaign, showOutcomeToast],
    );

    const handleBulkEmailError = useCallback((error: unknown) => {
        if (isBulkEmailNetworkError(error)) {
            const payload = buildBulkEmailNetworkErrorToast();
            toast.error(payload.message, { description: payload.description });
            return;
        }
        const apiError = extractBulkEmailApiError(error);
        if (apiError && isGraphRelatedApiError(apiError.code)) {
            const payload = buildBulkEmailGraphErrorToast();
            toast.error(payload.message, { description: payload.description });
            return;
        }
        toast.error(getApiError(error) || 'Failed to send bulk email.');
    }, []);

    useEffect(() => {
        onDirtyChange?.(isDirty);
    }, [isDirty, onDirtyChange]);

    useEffect(() => {
        if (restoreDraft()) {
            toast.message('Draft restored from your last session.');
        }
    }, [restoreDraft]);

    const senderEmail = campaign.bulkEmailConfig?.sender_email ?? '';
    const maxCcRecipients = campaign.bulkEmailConfig?.max_cc_recipients ?? 20;
    const maxBccRecipients = campaign.bulkEmailConfig?.max_bcc_recipients ?? 20;

    const attachmentLabels = useMemo(
        () => [
            ...campaign.attachments
                .filter((a) => campaign.checkedAttachments.has(a.id))
                .map((a) => a.label),
            ...campaign.customAttachments.filter((item) => item.id).map((item) => item.filename),
        ],
        [campaign.attachments, campaign.checkedAttachments, campaign.customAttachments],
    );

    const activeBatchId = campaign.lastBatchResult?.id ?? campaign.lastBatchResult?.batch_id ?? null;
    const canCancelBatch =
        campaign.isSending &&
        Boolean(activeBatchId) &&
        ['queued', 'processing'].includes(campaign.lastBatchResult?.status ?? 'processing');

    const handleSaveDraft = useCallback(() => {
        saveBulkEmailDraft({
            templateId: campaign.templateId,
            subject: campaign.subject,
            bodyHtml: campaign.bodyHtml,
            fromAccountId: campaign.fromAccountId,
            checkedAttachments: [...campaign.checkedAttachments],
            ccAddresses: campaign.ccAddresses,
            bccAddresses: campaign.bccAddresses,
        });
        commitBaseline();
        toast.success('Draft saved locally.');
    }, [
        campaign.bodyHtml,
        campaign.checkedAttachments,
        campaign.ccAddresses,
        campaign.bccAddresses,
        campaign.fromAccountId,
        campaign.subject,
        campaign.templateId,
        commitBaseline,
    ]);

    const handleSendEmails = useCallback(async () => {
        if (sendInFlightRef.current) return;
        const { willSend, ready, selected } = campaign.stats;
        if (selected === 0) {
            toast.error('Select at least one recipient.');
            return;
        }
        if (ready === 0) {
            toast.error('No ready recipients to send to.');
            return;
        }
        if (!campaign.subject.trim()) {
            toast.error('Subject is required.');
            return;
        }
        if (!campaign.bodyHtml.trim()) {
            toast.error('Message body is required.');
            return;
        }
        if (campaign.isUploadingAttachments) {
            toast.error('Please wait for attachment uploads to finish.');
            return;
        }
        if (campaign.customAttachments.some((item) => !item.id)) {
            toast.error('One or more attachments failed to upload.');
            return;
        }

        const ccValidation = validateEmailAddressList(
            campaign.ccAddresses,
            maxCcRecipients,
            'CC',
        );
        if (!ccValidation.ok) {
            toast.error(ccValidation.error);
            return;
        }
        const bccValidation = validateEmailAddressList(
            campaign.bccAddresses,
            maxBccRecipients,
            'BCC',
        );
        if (!bccValidation.ok) {
            toast.error(bccValidation.error);
            return;
        }

        const readyRecipients = campaign.recipients.filter((r) => r.selected && r.status === 'ready');
        const customAttachmentIds = campaign.customAttachments
            .filter((item) => item.id)
            .map((item) => item.id as number);
        const mergePayload = resolveMergePayload(campaign.fromAccountId);
        if (
            mergePayload.merge_mode === 'selected_coordinator' &&
            !Number.isFinite(mergePayload.merge_coordinator_id ?? NaN)
        ) {
            toast.error('Select a valid sender from the From dropdown.');
            return;
        }

        campaign.setIsSending(true);
        campaign.setSendProgress(null);
        campaign.setReportOpen(false);
        sendInFlightRef.current = true;

        try {
            const created = await sendBulkEmail({
                job_id: campaign.jobContext?.jobId ?? null,
                subject: campaign.subject.trim(),
                body_html: campaign.bodyHtml,
                merge_mode: mergePayload.merge_mode,
                merge_coordinator_id: mergePayload.merge_coordinator_id,
                attachment_types: [...campaign.checkedAttachments],
                custom_attachment_ids: customAttachmentIds,
                request_key: generateRequestKey(),
                recipients: readyRecipients.map((recipient) => ({
                    candidate_id: recipient.id,
                    coordinator_id: resolveRecipientCoordinatorId(recipient),
                })),
                cc_addresses: ccValidation.normalized,
                bcc_addresses: bccValidation.normalized,
            });

            const batchId = created.batch_id ?? created.id;
            storeActiveBulkEmailBatchId(batchId);
            campaign.setLastBatchResult(created);
            toast.message(`Batch queued. Sending to ${willSend} recipient${willSend === 1 ? '' : 's'}…`);

            activePollControllerRef.current?.abort();
            activePollControllerRef.current = new AbortController();
            const finalBatch = await pollBulkEmailBatch(batchId, {
                onProgress: (batch) => {
                    campaign.setLastBatchResult(batch);
                    campaign.setSendProgress({
                        sent: batch.sent_count ?? batch.sent ?? 0,
                        failed: batch.failed_count ?? batch.failed ?? 0,
                        skipped: batch.skipped_count ?? batch.skipped ?? 0,
                    });
                },
                signal: activePollControllerRef.current.signal,
            });
            applyBatchResult(finalBatch);
            campaign.clearCustomAttachments();
        } catch (error) {
            handleBulkEmailError(error);
        } finally {
            campaign.setIsSending(false);
            sendInFlightRef.current = false;
            activePollControllerRef.current = null;
        }
    }, [applyBatchResult, campaign, handleBulkEmailError, maxBccRecipients, maxCcRecipients]);

    const handleRetryFailed = useCallback(async () => {
        const batch = campaign.lastBatchResult;
        if (!batch) return;
        const failedCount = batch.recipients.filter((row) => row.status === 'failed').length;
        if (failedCount === 0) {
            toast.message('No failed recipients to retry.');
            return;
        }

        setIsRetrying(true);
        campaign.setIsSending(true);
        try {
            const retried = await retryBulkEmailBatch(batch.id);
            storeActiveBulkEmailBatchId(batch.id);
            campaign.setLastBatchResult(retried);
            toast.message(`Retrying ${failedCount} failed recipient${failedCount === 1 ? '' : 's'}…`);
            activePollControllerRef.current?.abort();
            activePollControllerRef.current = new AbortController();
            const finalBatch = await pollBulkEmailBatch(batch.id, {
                onProgress: (progressBatch) => {
                    campaign.setLastBatchResult(progressBatch);
                    campaign.setSendProgress({
                        sent: progressBatch.sent_count ?? progressBatch.sent ?? 0,
                        failed: progressBatch.failed_count ?? progressBatch.failed ?? 0,
                        skipped: progressBatch.skipped_count ?? progressBatch.skipped ?? 0,
                    });
                },
                signal: activePollControllerRef.current.signal,
            });
            applyBatchResult(finalBatch);
        } catch (error) {
            handleBulkEmailError(error);
        } finally {
            setIsRetrying(false);
            campaign.setIsSending(false);
            activePollControllerRef.current = null;
        }
    }, [applyBatchResult, campaign, handleBulkEmailError]);

    const handleCancelBatch = useCallback(async () => {
        if (!activeBatchId) return;
        try {
            activePollControllerRef.current?.abort();
            const cancelled = await cancelBulkEmailBatch(activeBatchId);
            clearActiveBulkEmailBatchId();
            campaign.setIsSending(false);
            campaign.setLastBatchResult(cancelled);
            campaign.setSendProgress({
                sent: cancelled.sent_count ?? cancelled.sent ?? 0,
                failed: cancelled.failed_count ?? cancelled.failed ?? 0,
                skipped: cancelled.skipped_count ?? cancelled.skipped ?? 0,
            });
            toast.message('Bulk email batch cancelled.');
        } catch (error) {
            handleBulkEmailError(error);
        } finally {
            sendInFlightRef.current = false;
            activePollControllerRef.current = null;
        }
    }, [activeBatchId, campaign, handleBulkEmailError]);

    useEffect(() => {
        let cancelled = false;
        const candidate = campaign.previewRecipient;
        if (!candidate || !campaign.subject.trim() || !campaign.bodyHtml.trim()) {
            setPreview({
                subject: campaign.subject,
                body_html: campaign.bodyHtml,
                sender_email: senderEmail,
                recipient_email: candidate?.email || '',
            });
            setPreviewLoading(false);
            setPreviewError(null);
            return;
        }

        setPreviewLoading(true);
        setPreviewError(null);
        const mergePayload = resolveMergePayload(campaign.fromAccountId);
        const previewCoordinatorId = resolveRecipientCoordinatorId(candidate);

        const timer = window.setTimeout(async () => {
            try {
                const data = await previewBulkEmail({
                    candidate_id: candidate.id,
                    coordinator_id: previewCoordinatorId,
                    job_id: campaign.jobContext?.jobId ?? null,
                    subject: campaign.subject,
                    body_html: campaign.bodyHtml,
                    merge_mode: mergePayload.merge_mode,
                    merge_coordinator_id: mergePayload.merge_coordinator_id,
                    cc_addresses: campaign.ccAddresses,
                    bcc_addresses: campaign.bccAddresses,
                });
                if (!cancelled) {
                    setPreview(data);
                    setPreviewLoading(false);
                }
            } catch (error) {
                if (!cancelled) {
                    setPreviewLoading(false);
                    setPreviewError(getApiError(error));
                }
            }
        }, 250);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [
        campaign.bodyHtml,
        campaign.bccAddresses,
        campaign.ccAddresses,
        campaign.fromAccountId,
        campaign.jobContext?.jobId,
        campaign.previewRecipient,
        campaign.previewRecipient?.candidate_coordinator,
        campaign.previewRecipient?.candidate_coordinator_id,
        campaign.subject,
        senderEmail,
    ]);

    useEffect(() => {
        let cancelled = false;
        const persistedBatchId = loadActiveBulkEmailBatchId();
        if (!persistedBatchId || campaign.lastBatchResult) return;

        const resume = async () => {
            try {
                const batch = await fetchBulkEmailBatch(persistedBatchId);
                if (cancelled) return;
                campaign.setLastBatchResult(batch);
                campaign.setSendProgress({
                    sent: batch.sent_count ?? batch.sent ?? 0,
                    failed: batch.failed_count ?? batch.failed ?? 0,
                    skipped: batch.skipped_count ?? batch.skipped ?? 0,
                });
                if (['completed', 'partial', 'failed', 'cancelled'].includes(batch.status)) {
                    applyBatchResult(batch);
                    return;
                }
                campaign.setIsSending(true);
                activePollControllerRef.current?.abort();
                activePollControllerRef.current = new AbortController();
                const finalBatch = await pollBulkEmailBatch(persistedBatchId, {
                    onProgress: (progressBatch) => {
                        campaign.setLastBatchResult(progressBatch);
                        campaign.setSendProgress({
                            sent: progressBatch.sent_count ?? progressBatch.sent ?? 0,
                            failed: progressBatch.failed_count ?? progressBatch.failed ?? 0,
                            skipped: progressBatch.skipped_count ?? progressBatch.skipped ?? 0,
                        });
                    },
                    signal: activePollControllerRef.current.signal,
                });
                if (!cancelled) {
                    applyBatchResult(finalBatch);
                    campaign.setIsSending(false);
                }
            } catch (error) {
                if (!cancelled) {
                    campaign.setIsSending(false);
                    handleBulkEmailError(error);
                }
            }
        };

        void resume();
        return () => {
            cancelled = true;
        };
    }, [applyBatchResult, campaign, handleBulkEmailError]);

    useEffect(() => {
        if (!campaign.lastBatchResult) return;
        if (['completed', 'partial', 'failed', 'cancelled'].includes(campaign.lastBatchResult.status)) {
            clearActiveBulkEmailBatchId();
        }
    }, [campaign.lastBatchResult]);

    useEffect(() => {
        return () => {
            activePollControllerRef.current?.abort();
        };
    }, []);

    return (
        <div
            className={cn(
                'flex min-h-0 flex-col overflow-hidden',
                modal ? 'h-full' : '-m-4 h-[calc(100dvh-3.5rem)] sm:-m-6 lg:-m-8',
            )}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <header
                className={cn(
                    'shrink-0 border-b border-gray-100 bg-[#F9FAFB] px-6 py-4',
                    modal && 'cursor-grab select-none pr-16',
                    modal && isDragging && 'cursor-grabbing',
                )}
                onPointerDown={modal ? onHeaderPointerDown : undefined}
            >
                {!modal ? (
                    <Link
                        href="/candidates"
                        className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 transition hover:text-purple-700"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to Candidates
                    </Link>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-[#31115F] sm:text-2xl">
                            <Mail className="h-6 w-6 text-purple-600" />
                            Send Bulk Email
                        </h1>
                    </div>
                </div>
            </header>

            <div className="min-h-0 flex-1 overflow-hidden px-6 pb-4 pt-3">
                <ResizableLayout
                    recipients={
                        <RecipientPanel
                            recipients={campaign.recipients}
                            filteredRecipients={campaign.filteredRecipients}
                            searchQuery={campaign.searchQuery}
                            activeFilter={campaign.activeFilter}
                            previewRecipientId={campaign.previewRecipientId}
                            stats={{
                                selected: campaign.stats.selected,
                                ready: campaign.stats.ready,
                                skipped: campaign.stats.skipped,
                            }}
                            onSearchChange={campaign.setSearchQuery}
                            onFilterChange={campaign.setActiveFilter}
                            onSelectPreview={campaign.setPreviewRecipientId}
                            onToggleSelected={campaign.toggleRecipientSelected}
                            onRemove={campaign.removeRecipient}
                            onSelectAllVisible={campaign.selectAllVisible}
                        />
                    }
                    compose={
                        <ComposePanel
                            templates={campaign.templates}
                            templateId={campaign.templateId}
                            selectedTemplate={campaign.selectedTemplate}
                            subject={campaign.subject}
                            bodyHtml={campaign.bodyHtml}
                            fromAccounts={campaign.fromAccounts}
                            fromAccountId={campaign.fromAccountId}
                            attachments={campaign.attachments}
                            checkedAttachments={campaign.checkedAttachments}
                            uploadConfig={campaign.uploadConfig}
                            customAttachments={campaign.customAttachments}
                            isUploadingAttachments={campaign.isUploadingAttachments}
                            onTemplateChange={campaign.applyTemplate}
                            onSubjectChange={campaign.setSubject}
                            onBodyChange={campaign.setBodyHtml}
                            onFromAccountChange={campaign.setFromAccountId}
                            onToggleAttachment={campaign.toggleAttachment}
                            onAddCustomFiles={campaign.addCustomFiles}
                            onRemoveCustomAttachment={campaign.removeCustomAttachment}
                            senderEmail={senderEmail}
                            ccAddresses={campaign.ccAddresses}
                            bccAddresses={campaign.bccAddresses}
                            maxCcRecipients={maxCcRecipients}
                            maxBccRecipients={maxBccRecipients}
                            onCcAddressesChange={campaign.setCcAddresses}
                            onBccAddressesChange={campaign.setBccAddresses}
                            disabled={campaign.isSending}
                        />
                    }
                    preview={
                        <EmailPreview
                            subject={preview?.subject ?? campaign.subject}
                            bodyHtml={preview?.body_html ?? campaign.bodyHtml}
                            fromLabel={senderEmail}
                            recipient={campaign.previewRecipient}
                            attachmentLabels={attachmentLabels}
                            senderEmail={senderEmail}
                            loading={previewLoading}
                            errorMessage={previewError}
                            ccAddresses={preview?.cc_addresses ?? campaign.ccAddresses}
                            bccAddresses={preview?.bcc_addresses ?? campaign.bccAddresses}
                        />
                    }
                />
            </div>

            <FooterActions
                stats={campaign.stats}
                onSaveDraft={handleSaveDraft}
                onSendEmails={handleSendEmails}
                onCancelBatch={handleCancelBatch}
                isSending={campaign.isSending}
                canCancel={canCancelBatch}
                sendProgress={campaign.sendProgress}
                showReport={Boolean(campaign.lastBatchResult)}
                failedCount={campaign.lastBatchResult?.failed_count ?? 0}
                onViewReport={() => campaign.setReportOpen(true)}
                onRetryFailed={handleRetryFailed}
                isRetrying={isRetrying}
            />

            <BulkEmailReportDialog
                open={campaign.reportOpen}
                batch={campaign.lastBatchResult}
                onClose={() => campaign.setReportOpen(false)}
                onRetryFailed={handleRetryFailed}
                isRetrying={isRetrying}
            />
        </div>
    );
}
