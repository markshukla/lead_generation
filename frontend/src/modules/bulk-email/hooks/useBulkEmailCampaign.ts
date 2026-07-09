'use client';

import { useCallback, useMemo, useState } from 'react';
import { MOCK_ATTACHMENTS } from '@/modules/bulk-email/data/mockAttachments';
import { MOCK_EMAIL_TEMPLATES, MOCK_FROM_ACCOUNTS } from '@/modules/bulk-email/data/mockTemplates';
import type {
    BulkEmailJobContext,
    BulkEmailRecipient,
    BulkEmailSource,
    RecipientFilter,
} from '@/modules/bulk-email/types';
import { computeCampaignStats } from '@/modules/bulk-email/utils/campaignUtils';
import { loadBulkEmailDraft, loadInitialRecipients } from '@/modules/bulk-email/utils/navigation';

type EmailContentBaseline = {
    templateId: string;
    subject: string;
    bodyHtml: string;
    checkedAttachmentIds: string[];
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
    const template = MOCK_EMAIL_TEMPLATES[1] ?? MOCK_EMAIL_TEMPLATES[0];
    return {
        templateId: template?.id ?? 'blank',
        subject: template?.subject ?? '',
        bodyHtml: template?.body ?? '',
        checkedAttachmentIds: snapshotAttachmentIds(new Set(['resume', 'jd'])),
    };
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
    const [templateId, setTemplateId] = useState(() => MOCK_EMAIL_TEMPLATES[1]?.id ?? 'blank');
    const [subject, setSubject] = useState(() => MOCK_EMAIL_TEMPLATES[1]?.subject ?? '');
    const [bodyHtml, setBodyHtml] = useState(() => MOCK_EMAIL_TEMPLATES[1]?.body ?? '');
    const [fromAccountId, setFromAccountId] = useState(MOCK_FROM_ACCOUNTS[0].id);
    const [checkedAttachments, setCheckedAttachments] = useState<Set<string>>(
        () => new Set(['resume', 'jd']),
    );
    const [baseline, setBaseline] = useState<EmailContentBaseline>(initialBaselineFromTemplate);

    const selectedTemplate = useMemo(
        () => MOCK_EMAIL_TEMPLATES.find((t) => t.id === templateId) ?? MOCK_EMAIL_TEMPLATES[0],
        [templateId],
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

    const stats = useMemo(
        () => computeCampaignStats(recipients, checkedAttachments),
        [checkedAttachments, recipients],
    );

    const applyTemplate = useCallback((nextTemplateId: string) => {
        const template = MOCK_EMAIL_TEMPLATES.find((t) => t.id === nextTemplateId);
        if (!template) return;
        setTemplateId(nextTemplateId);
        setSubject(template.subject);
        setBodyHtml(template.body);
    }, []);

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

    const restoreDraft = useCallback(() => {
        const draft = loadBulkEmailDraft();
        if (!draft) return false;
        setTemplateId(draft.templateId);
        setSubject(draft.subject);
        setBodyHtml(draft.bodyHtml);
        setFromAccountId(draft.fromAccountId);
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
        checkedAttachments,
        toggleAttachment,
        stats,
        toggleRecipientSelected,
        removeRecipient,
        selectAllVisible,
        restoreDraft,
        commitBaseline,
        isDirty,
        fromAccounts: MOCK_FROM_ACCOUNTS,
        attachments: MOCK_ATTACHMENTS,
        templates: MOCK_EMAIL_TEMPLATES,
        jobContext,
        source,
    };
}

/** @deprecated Use `useBulkEmail` */
export const useBulkEmailCampaign = useBulkEmail;
