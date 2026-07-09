'use client';

import { useCallback, useEffect, useMemo, type PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Mail } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { ComposePanel } from '@/modules/bulk-email/components/ComposePanel';
import { EmailPreview } from '@/modules/bulk-email/components/EmailPreview';
import { FooterActions } from '@/modules/bulk-email/components/FooterActions';
import { RecipientPanel } from '@/modules/bulk-email/components/RecipientPanel';
import { ResizableLayout } from '@/modules/bulk-email/components/ResizableLayout';
import { useBulkEmail } from '@/modules/bulk-email/hooks/useBulkEmailCampaign';
import type { BulkEmailJobContext, BulkEmailRecipient, BulkEmailSource } from '@/modules/bulk-email/types';
import { saveBulkEmailDraft } from '@/modules/bulk-email/utils/navigation';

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

    useEffect(() => {
        onDirtyChange?.(isDirty);
    }, [isDirty, onDirtyChange]);

    useEffect(() => {
        if (restoreDraft()) {
            toast.message('Draft restored from your last session.');
        }
    }, [restoreDraft]);

    const fromLabel = useMemo(
        () => campaign.fromAccounts.find((a) => a.id === campaign.fromAccountId)?.label ?? 'admin@gmail.com',
        [campaign.fromAccountId, campaign.fromAccounts],
    );

    const attachmentLabels = useMemo(
        () =>
            campaign.attachments
                .filter((a) => campaign.checkedAttachments.has(a.id))
                .map((a) => a.label),
        [campaign.attachments, campaign.checkedAttachments],
    );

    const handleSaveDraft = useCallback(() => {
        saveBulkEmailDraft({
            templateId: campaign.templateId,
            subject: campaign.subject,
            bodyHtml: campaign.bodyHtml,
            fromAccountId: campaign.fromAccountId,
            checkedAttachments: [...campaign.checkedAttachments],
        });
        commitBaseline();
        toast.success('Draft saved locally.');
    }, [
        campaign.bodyHtml,
        campaign.checkedAttachments,
        campaign.fromAccountId,
        campaign.subject,
        campaign.templateId,
        commitBaseline,
    ]);

    const handleSchedule = useCallback(() => {
        toast.message('Schedule picker will open when backend is connected.');
    }, []);

    const handleSendEmails = useCallback(() => {
        const { willSend, ready, selected } = campaign.stats;
        if (selected === 0) {
            toast.error('Select at least one recipient.');
            return;
        }
        if (ready === 0) {
            toast.error('No ready recipients to send to.');
            return;
        }
        toast.success(`Campaign prepared for ${willSend} recipient${willSend === 1 ? '' : 's'} (mock).`);
    }, [campaign.stats]);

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
                            onTemplateChange={campaign.applyTemplate}
                            onSubjectChange={campaign.setSubject}
                            onBodyChange={campaign.setBodyHtml}
                            onFromAccountChange={campaign.setFromAccountId}
                            onToggleAttachment={campaign.toggleAttachment}
                        />
                    }
                    preview={
                        <EmailPreview
                            subject={campaign.subject}
                            bodyHtml={campaign.bodyHtml}
                            fromLabel={fromLabel}
                            recipient={campaign.previewRecipient}
                            jobContext={campaign.jobContext}
                            attachmentLabels={attachmentLabels}
                        />
                    }
                />
            </div>

            <FooterActions
                stats={campaign.stats}
                onSaveDraft={handleSaveDraft}
                onSchedule={handleSchedule}
                onSendEmails={handleSendEmails}
            />
        </div>
    );
}
