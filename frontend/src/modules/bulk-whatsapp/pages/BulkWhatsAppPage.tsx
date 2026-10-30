'use client';

import {
    useCallback,
    useMemo,
    useState,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import { toast } from 'sonner';
import { WhatsAppComposePanel } from '@/modules/bulk-whatsapp/components/WhatsAppComposePanel';
import { WhatsAppPreview } from '@/modules/bulk-whatsapp/components/WhatsAppPreview';
import { WhatsAppRecipientFilters } from '@/modules/bulk-whatsapp/components/WhatsAppRecipientFilters';
import { FooterActions } from '@/modules/bulk-email/components/FooterActions';
import { RecipientPanel } from '@/modules/bulk-email/components/RecipientPanel';
import { ResizableLayout } from '@/modules/bulk-email/components/ResizableLayout';
import { useBulkWhatsAppCampaign } from '@/modules/bulk-whatsapp/hooks/useBulkWhatsAppCampaign';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';
import { CandidateWhatsAppService } from '@/modules/candidates/services/candidateWhatsAppService';
import { useWhatsAppTemplatesQuery } from '@/hooks/useWhatsAppTemplates';
import { getErrorMessage, type WhatsAppTemplateRecord } from '@/modules/whatsapp/types';

type BulkWhatsAppPageProps = {
    modal?: boolean;
    onHeaderPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
    isDragging?: boolean;
    recipients?: BulkEmailRecipient[];
    onFinished?: () => void;
};

export function BulkWhatsAppPage({
    modal = false,
    onHeaderPointerDown,
    isDragging = false,
    recipients = [],
    onFinished,
}: BulkWhatsAppPageProps) {
    const campaign = useBulkWhatsAppCampaign({ recipients });
    const { restoreDraft, commitBaseline, isDirty } = campaign;
    const [isSending, setIsSending] = useState(false);
    const [headerFile, setHeaderFile] = useState<File | null>(null);
    const [variables, setVariables] = useState<Record<string, string>>({});

    // When template changes, reset file and variables
    const handleTemplateChange = useCallback(
        (templateName: string) => {
            campaign.setSelectedTemplateName(templateName);
            setHeaderFile(null);
            setVariables({});
        },
        [campaign]
    );

    const { data: templateData, isLoading: isLoadingTemplates } = useWhatsAppTemplatesQuery({
        limit: 100,
        status: 'Approved' // Usually only want approved templates for sending
    });

    const templates = useMemo((): WhatsAppTemplateRecord[] => {
        if (!templateData?.templates) return [];
        return templateData.templates as WhatsAppTemplateRecord[];
    }, [templateData]);

    const selectedTemplateObj = useMemo(() => {
        if (!campaign.selectedTemplateName || !templates) return null;
        return templates.find((t) => t.name === campaign.selectedTemplateName) || null;
    }, [campaign.selectedTemplateName, templates]);

    const handleSendWhatsApp = useCallback(async () => {
        const { ready, selected } = campaign.stats;
        if (selected === 0) {
            toast.error('Select at least one recipient.');
            return;
        }
        if (ready === 0) {
            toast.error('No ready recipients (with valid phone numbers) to send to.');
            return;
        }
        const readyRecipients = campaign.allRecipients.filter((r) => r.selected && r.status === 'ready');
        
        if (!campaign.selectedTemplateName) {
            toast.error('Please select a WhatsApp template.');
            return;
        }

        const headerType = selectedTemplateObj?.header_type ?? '';
        const needsMedia = selectedTemplateObj ? ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(String(headerType)) : false;
        if (needsMedia && !headerFile) {
            toast.error(`Please select a ${String(selectedTemplateObj?.header_type ?? 'media').toLowerCase()} file for the template header.`);
            return;
        }

        const bodyVarsMatch = selectedTemplateObj?.body ? Array.from(new Set(selectedTemplateObj.body.match(/\{\{(\d+)\}\}/g) || [])) : [];
        const numVars = bodyVarsMatch.length;
        if (numVars > 0 && Object.keys(variables).length !== numVars) {
            toast.error('Please fill out all template variables.');
            return;
        }

        setIsSending(true);

        // Build componentsData
        const componentsData = Object.keys(variables).length > 0 ? [{
            type: 'body',
            parameters: Object.keys(variables).map(key => ({
                type: 'text',
                text: variables[key]
            }))
        }] : [];

        try {
            const formData = new FormData();
            formData.append('candidate_ids', JSON.stringify(readyRecipients.map((r) => Number(r.id))));
            formData.append('templateName', campaign.selectedTemplateName);
            formData.append('languageCode', selectedTemplateObj?.language || 'en');
            formData.append('components', JSON.stringify(componentsData));
            
            if (headerFile) {
                formData.append('file', headerFile);
            }

            await CandidateWhatsAppService.bulk_send(formData);
            
            toast.success(`Successfully queued WhatsApp messages for ${readyRecipients.length} candidate(s).`);
            campaign.commitBaseline();
            onFinished?.();
        } catch (error: unknown) {
            toast.error(getErrorMessage(error) || 'Failed to send WhatsApp messages.');
        } finally {
            setIsSending(false);
        }
    }, [campaign, onFinished, selectedTemplateObj, headerFile, variables]);

    const handleDiscard = useCallback(() => {
        restoreDraft();
    }, [restoreDraft]);

    const whatsappStats = {
        total: campaign.stats.selected + campaign.stats.skipped,
        selected: campaign.stats.selected,
        ready: campaign.stats.ready,
        missingEmail: campaign.stats.missingPhone,
        invalidEmail: campaign.stats.invalidPhone,
        duplicate: campaign.stats.duplicate,
        skipped: campaign.stats.skipped,
        customAttachments: 0,
        attachments: 0,
        totalAttachmentSizeMb: 0,
        estimatedSizeMb: 0,
        customAttachmentCount: 0,
        customSizeMb: 0,
        maxTotalAttachmentSizeMb: 0,
        willSend: campaign.stats.ready,
    };

    return (
        <div className="flex h-full min-h-0 w-full flex-col bg-gray-50">
            {/* Header */}
            <div
                className={`flex shrink-0 items-center justify-between border-b border-gray-100 bg-white px-4 py-3 sm:px-6 sm:py-4 ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
                onPointerDown={onHeaderPointerDown}
            >
                <div className="flex items-center gap-3 pr-[10rem] lg:pr-0">
                    <div>
                        <h2 id="bulk-whatsapp-title" className="text-sm font-semibold text-gray-900 sm:text-base">
                            Bulk WhatsApp
                        </h2>
                        <div className="mt-0.5 text-xs text-gray-500">
                            Fire-and-forget sending
                        </div>
                    </div>
                </div>
                <div />
            </div>

            {/* Layout */}
            <div className="relative min-h-0 flex-1">
                <ResizableLayout
                    recipients={
                        <RecipientPanel
                            recipients={campaign.allRecipients}
                            filteredRecipients={campaign.filteredRecipients}
                            searchQuery={campaign.searchQuery}
                            activeFilter={campaign.activeFilter}
                            previewRecipientId={campaign.previewRecipientId}
                            stats={campaign.stats}
                            variant="whatsapp"
                            filtersSlot={
                                <WhatsAppRecipientFilters
                                    activeFilter={campaign.activeFilter}
                                    onChange={campaign.setActiveFilter}
                                />
                            }
                            onSearchChange={campaign.setSearchQuery}
                            onFilterChange={campaign.setActiveFilter}
                            onSelectPreview={campaign.setPreviewRecipientId}
                            onToggleSelected={campaign.toggleSelected}
                            onRemove={campaign.removeRecipient}
                            onSelectAllVisible={campaign.selectAllVisible}
                        />
                    }
                    compose={
                        <WhatsAppComposePanel
                            templates={templates}
                            selectedTemplateName={campaign.selectedTemplateName}
                            onTemplateChange={handleTemplateChange}
                            isLoadingTemplates={isLoadingTemplates}
                            headerFile={headerFile}
                            onHeaderFileChange={setHeaderFile}
                            variables={variables}
                            onVariableChange={(k, v) => setVariables(prev => ({ ...prev, [k]: v }))}
                        />
                    }
                    preview={
                        <WhatsAppPreview
                            selectedTemplateObj={selectedTemplateObj}
                            recipient={campaign.previewRecipient}
                            variables={variables}
                            headerFile={headerFile}
                        />
                    }
                />
            </div>

            {/* Footer */}
            <FooterActions
                stats={whatsappStats}
                onSaveDraft={() => {}}
                onSendEmails={handleSendWhatsApp}
                isSending={isSending}
                sendLabel="Send WhatsApp"
            />
        </div>
    );
}
