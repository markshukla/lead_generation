'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { generateRequestKey } from '@/lib/generateRequestKey';
import type {
    AttachmentOption,
    BulkEmailJobContext,
    BulkEmailRecipient,
    BulkEmailSource,
    BulkEmailUploadConfig,
    CustomBulkEmailAttachment,
    EmailTemplate,
    RecipientFilter,
} from '@/modules/bulk-email/types';
import {
    buildFromAccountOptions,
    BULK_EMAIL_FROM_AUTO,
    computeCampaignStats,
    isValidFromSelection,
    resolveDefaultFromAccountId,
} from '@/modules/bulk-email/utils/campaignUtils';
import { loadBulkEmailDraft, loadInitialRecipients } from '@/modules/bulk-email/utils/navigation';
import {
    deleteBulkEmailAttachment,
    fetchBulkEmailConfig,
    uploadBulkEmailAttachment,
    type BulkEmailBatchDetail,
    type BulkEmailConfig,
} from '@/modules/bulk-email/services/bulkEmailService';
import { validateCustomAttachmentFile } from '@/modules/bulk-email/utils/bulkEmailAttachmentValidation';
import { toast } from 'sonner';

type EmailContentBaseline = {
    templateId: string;
    subject: string;
    bodyHtml: string;
    checkedAttachmentIds: string[];
};

const EMPTY_TEMPLATE: EmailTemplate = {
    id: 'blank',
    label: 'Blank',
    description: 'Start from an empty email.',
    subject: '',
    body: '',
    createdBy: 'System',
    lastUpdated: 'Backend',
    variablesUsed: [],
};

function snapshotAttachmentIds(checked: Set<string>): string[] {
    return [...checked].sort();
}

function contentMatchesBaseline(
    baseline: EmailContentBaseline,
    templateId: string,
    subject: string,
    bodyHtml: string,
    checkedAttachments: Set<string>,
): boolean {
    return (
        baseline.templateId === templateId &&
        baseline.subject === subject &&
        baseline.bodyHtml === bodyHtml &&
        baseline.checkedAttachmentIds.join('|') === snapshotAttachmentIds(checkedAttachments).join('|')
    );
}

function initialBaselineFromTemplate(): EmailContentBaseline {
    return {
        templateId: EMPTY_TEMPLATE.id,
        subject: EMPTY_TEMPLATE.subject,
        bodyHtml: EMPTY_TEMPLATE.body,
        checkedAttachmentIds: [],
    };
}

function mapTemplates(config: BulkEmailConfig | null): EmailTemplate[] {
    if (!config?.templates?.length) {
        return [EMPTY_TEMPLATE];
    }
    return config.templates.map((template) => ({
        id: template.id,
        label: template.label,
        description: template.description,
        subject: template.subject,
        body: template.body_html,
        createdBy: 'Backend',
        lastUpdated: 'Backend',
        variablesUsed: [],
    }));
}

function mapAttachments(config: BulkEmailConfig | null): AttachmentOption[] {
    return (config?.attachment_options || []).map((attachment) => ({
        id: attachment.id,
        label: attachment.label,
        sizeMb: Math.round((attachment.size_bytes / (1024 * 1024)) * 10) / 10,
    }));
}

export type UseBulkEmailOptions = {
    recipients?: BulkEmailRecipient[];
    jobContext?: BulkEmailJobContext | null;
    source?: BulkEmailSource;
};

export function useBulkEmail({
    recipients: initialRecipients,
    jobContext = null,
    source = 'standalone',
}: UseBulkEmailOptions = {}) {
    const resolvedRecipients = useMemo(
        () =>
            initialRecipients && initialRecipients.length > 0
                ? initialRecipients
                : loadInitialRecipients(),
        [initialRecipients],
    );

    const [recipients, setRecipients] = useState<BulkEmailRecipient[]>(resolvedRecipients);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeFilter, setActiveFilter] = useState<RecipientFilter>('all');
    const [previewRecipientId, setPreviewRecipientId] = useState<number | null>(
        resolvedRecipients[0]?.id ?? null,
    );
    const [templateId, setTemplateId] = useState(EMPTY_TEMPLATE.id);
    const [subject, setSubject] = useState('');
    const [bodyHtml, setBodyHtml] = useState('');
    const [fromAccountId, setFromAccountId] = useState(BULK_EMAIL_FROM_AUTO);
    const [ccAddresses, setCcAddresses] = useState<string[]>([]);
    const [bccAddresses, setBccAddresses] = useState<string[]>([]);
    const [checkedAttachments, setCheckedAttachments] = useState<Set<string>>(() => new Set());
    const [customAttachments, setCustomAttachments] = useState<CustomBulkEmailAttachment[]>([]);
    const [isUploadingAttachments, setIsUploadingAttachments] = useState(false);
    const [baseline, setBaseline] = useState<EmailContentBaseline>(initialBaselineFromTemplate);
    const [bulkEmailConfig, setBulkEmailConfig] = useState<BulkEmailConfig | null>(null);
    const [isSending, setIsSending] = useState(false);
    const [sendProgress, setSendProgress] = useState<{
        sent: number;
        failed: number;
        skipped: number;
    } | null>(null);
    const [lastBatchResult, setLastBatchResult] = useState<BulkEmailBatchDetail | null>(null);
    const [reportOpen, setReportOpen] = useState(false);
    const templates = useMemo(() => mapTemplates(bulkEmailConfig), [bulkEmailConfig]);
    const attachments = useMemo(() => mapAttachments(bulkEmailConfig), [bulkEmailConfig]);

    useEffect(() => {
        let cancelled = false;
        fetchBulkEmailConfig()
            .then((config) => {
                if (cancelled) return;
                setBulkEmailConfig(config);
                const nextTemplates = mapTemplates(config);
                const firstTemplate = nextTemplates[0] ?? EMPTY_TEMPLATE;
                setTemplateId((prev) => (prev === EMPTY_TEMPLATE.id ? firstTemplate.id : prev));
                setSubject((prev) => prev || firstTemplate.subject);
                setBodyHtml((prev) => prev || firstTemplate.body);
                setCheckedAttachments((prev) =>
                    prev.size > 0 ? prev : new Set(config.supported_attachment_types || []),
                );
                setBaseline((current) =>
                    current.templateId !== EMPTY_TEMPLATE.id || current.subject || current.bodyHtml
                        ? current
                        : {
                              templateId: firstTemplate.id,
                              subject: firstTemplate.subject,
                              bodyHtml: firstTemplate.body,
                              checkedAttachmentIds: snapshotAttachmentIds(
                                  new Set(config.supported_attachment_types || []),
                              ),
                          },
                );
                const fromOptions = buildFromAccountOptions(config.coordinators || []);
                setFromAccountId((prev) => {
                    if (prev && isValidFromSelection(prev, fromOptions)) {
                        return prev;
                    }
                    return resolveDefaultFromAccountId();
                });
            })
            .catch(() => {
                if (!cancelled) setBulkEmailConfig(null);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const fromAccounts = useMemo(
        () => buildFromAccountOptions(bulkEmailConfig?.coordinators || []),
        [bulkEmailConfig?.coordinators],
    );

    const selectedTemplate = useMemo(
        () => templates.find((t) => t.id === templateId) ?? templates[0] ?? EMPTY_TEMPLATE,
        [templateId, templates],
    );

    const filteredRecipients = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return recipients.filter((recipient) => {
            const matchesSearch =
                !q ||
                recipient.full_name.toLowerCase().includes(q) ||
                (recipient.email || '').toLowerCase().includes(q) ||
                (recipient.phone || '').toLowerCase().includes(q) ||
                recipient.job_title.toLowerCase().includes(q) ||
                recipient.company_name.toLowerCase().includes(q);
            const matchesFilter =
                activeFilter === 'all'
                    ? true
                    : activeFilter === 'selected'
                      ? recipient.selected
                      : recipient.status === activeFilter;
            return matchesSearch && matchesFilter;
        });
    }, [activeFilter, recipients, searchQuery]);

    const previewRecipient = useMemo(
        () =>
            recipients.find((r) => r.id === previewRecipientId) ??
            filteredRecipients[0] ??
            recipients[0] ??
            null,
        [filteredRecipients, previewRecipientId, recipients],
    );

    const uploadConfig: BulkEmailUploadConfig | null = bulkEmailConfig?.upload_config ?? null;

    const stats = useMemo(
        () =>
            computeCampaignStats(
                recipients,
                attachments,
                checkedAttachments,
                customAttachments,
                uploadConfig,
            ),
        [attachments, checkedAttachments, customAttachments, recipients, uploadConfig],
    );

    const applyTemplate = useCallback((nextTemplateId: string) => {
        const template = templates.find((t) => t.id === nextTemplateId);
        if (!template) return;
        setTemplateId(nextTemplateId);
        setSubject(template.subject);
        setBodyHtml(template.body);
    }, [templates]);

    const toggleRecipientSelected = useCallback((id: number) => {
        setRecipients((prev) =>
            prev.map((r) => (r.id === id ? { ...r, selected: !r.selected } : r)),
        );
    }, []);

    const removeRecipient = useCallback((id: number) => {
        setRecipients((prev) => {
            const next = prev.filter((r) => r.id !== id);
            if (previewRecipientId === id) {
                setPreviewRecipientId(next[0]?.id ?? null);
            }
            return next;
        });
    }, [previewRecipientId]);

    const selectAllVisible = useCallback(() => {
        const visibleIds = new Set(filteredRecipients.map((r) => r.id));
        setRecipients((prev) =>
            prev.map((r) => (visibleIds.has(r.id) ? { ...r, selected: true } : r)),
        );
    }, [filteredRecipients]);

    const toggleAttachment = useCallback((id: string) => {
        setCheckedAttachments((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const addCustomFiles = useCallback(
        async (files: FileList) => {
            if (!uploadConfig) {
                toast.error('Attachment settings are not available yet.');
                return;
            }

            setIsUploadingAttachments(true);
            let workingAttachments = customAttachments;
            let uploadedIds = workingAttachments.filter((item) => item.id).map((item) => item.id as number);

            for (const file of Array.from(files)) {
                const localKey = generateRequestKey();
                const validation = validateCustomAttachmentFile(
                    file,
                    uploadConfig,
                    workingAttachments.filter((item) => item.id),
                );
                if (!validation.ok) {
                    toast.error(validation.message);
                    continue;
                }

                workingAttachments = [
                    ...workingAttachments,
                    {
                        localKey,
                        filename: file.name,
                        sizeBytes: file.size,
                        contentType: file.type,
                        uploadProgress: 0,
                    },
                ];
                setCustomAttachments(workingAttachments);

                try {
                    const uploaded = await uploadBulkEmailAttachment(file, uploadedIds, (progress) => {
                        setCustomAttachments((prev) =>
                            prev.map((item) =>
                                item.localKey === localKey ? { ...item, uploadProgress: progress } : item,
                            ),
                        );
                    });
                    uploadedIds = [...uploadedIds, uploaded.id];
                    workingAttachments = workingAttachments.map((item) =>
                        item.localKey === localKey
                            ? {
                                  localKey,
                                  id: uploaded.id,
                                  filename: uploaded.filename,
                                  sizeBytes: uploaded.size_bytes,
                                  contentType: uploaded.content_type,
                                  uploadedAt: uploaded.uploaded_at,
                                  uploadProgress: 100,
                              }
                            : item,
                    );
                    setCustomAttachments(workingAttachments);
                } catch (error) {
                    workingAttachments = workingAttachments.filter((item) => item.localKey !== localKey);
                    setCustomAttachments(workingAttachments);
                    const message =
                        (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data
                            ?.error?.message || 'Failed to upload attachment.';
                    toast.error(message);
                }
            }

            setIsUploadingAttachments(false);
        },
        [customAttachments, uploadConfig],
    );

    const removeCustomAttachment = useCallback(async (localKey: string) => {
        const target = customAttachments.find((item) => item.localKey === localKey);
        if (!target) return;
        if (target.id) {
            try {
                await deleteBulkEmailAttachment(target.id);
            } catch {
                toast.error('Unable to remove attachment.');
                return;
            }
        }
        setCustomAttachments((prev) => prev.filter((item) => item.localKey !== localKey));
    }, [customAttachments]);

    const clearCustomAttachments = useCallback(() => {
        setCustomAttachments([]);
    }, []);

    const restoreDraft = useCallback(() => {
        const draft = loadBulkEmailDraft();
        if (!draft) return false;
        setTemplateId(draft.templateId);
        setSubject(draft.subject);
        setBodyHtml(draft.bodyHtml);
        setFromAccountId(draft.fromAccountId || BULK_EMAIL_FROM_AUTO);
        setCcAddresses(draft.ccAddresses || []);
        setBccAddresses(draft.bccAddresses || []);
        setCheckedAttachments(new Set(draft.checkedAttachments));
        setBaseline({
            templateId: draft.templateId,
            subject: draft.subject,
            bodyHtml: draft.bodyHtml,
            checkedAttachmentIds: snapshotAttachmentIds(new Set(draft.checkedAttachments)),
        });
        return true;
    }, []);

    const commitBaseline = useCallback(() => {
        setBaseline({
            templateId,
            subject,
            bodyHtml,
            checkedAttachmentIds: snapshotAttachmentIds(checkedAttachments),
        });
    }, [bodyHtml, checkedAttachments, subject, templateId]);

    const isDirty = useMemo(
        () => !contentMatchesBaseline(baseline, templateId, subject, bodyHtml, checkedAttachments),
        [baseline, bodyHtml, checkedAttachments, subject, templateId],
    );

    return {
        recipients,
        setRecipients,
        searchQuery,
        setSearchQuery,
        activeFilter,
        setActiveFilter,
        filteredRecipients,
        previewRecipientId,
        setPreviewRecipientId,
        previewRecipient,
        templateId,
        selectedTemplate,
        applyTemplate,
        subject,
        setSubject,
        bodyHtml,
        setBodyHtml,
        fromAccountId,
        setFromAccountId,
        ccAddresses,
        setCcAddresses,
        bccAddresses,
        setBccAddresses,
        checkedAttachments,
        toggleAttachment,
        customAttachments,
        addCustomFiles,
        removeCustomAttachment,
        clearCustomAttachments,
        isUploadingAttachments,
        uploadConfig,
        stats,
        toggleRecipientSelected,
        removeRecipient,
        selectAllVisible,
        restoreDraft,
        commitBaseline,
        isDirty,
        fromAccounts,
        attachments,
        templates,
        jobContext,
        source,
        bulkEmailConfig,
        isSending,
        setIsSending,
        sendProgress,
        setSendProgress,
        lastBatchResult,
        setLastBatchResult,
        reportOpen,
        setReportOpen,
    };
}

/** @deprecated Use `useBulkEmail` */
export const useBulkEmailCampaign = useBulkEmail;
