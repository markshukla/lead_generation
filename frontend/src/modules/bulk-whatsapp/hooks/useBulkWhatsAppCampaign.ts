import { useCallback, useState, useMemo } from 'react';
import type { BulkEmailRecipient, RecipientFilter } from '@/modules/bulk-email/types';
import { matchesRecipientFilter } from '@/modules/bulk-email/utils/campaignUtils';
import {
    resolvePhoneClassificationForRecipient,
    whatsappRecipientsFromInputs,
} from '@/modules/bulk-whatsapp/utils/recipients';

function buildWhatsAppRecipients(recipients: BulkEmailRecipient[]): BulkEmailRecipient[] {
    if (recipients.length === 0) return [];
    const hasPhoneStatuses = recipients.some((r) =>
        ['missing_phone', 'invalid_phone', 'duplicate', 'ready', 'skipped'].includes(r.status),
    );
    if (hasPhoneStatuses) {
        return recipients.map((r) => ({ ...r }));
    }
    return whatsappRecipientsFromInputs(
        recipients.map((r) => ({
            id: r.id,
            full_name: r.full_name,
            primary_email: r.email,
            phone: r.phone,
            linkedin_url: r.linkedin_url ?? null,
            job_title: r.job_title,
            company_name: r.company_name,
            candidate_status: r.candidate_status,
            resume: r.resume_attached ? 'attached' : null,
            shortlisted: r.shortlisted,
            candidate_coordinator: r.candidate_coordinator ?? null,
            candidate_coordinator_id: r.candidate_coordinator_id ?? null,
        })),
    );
}

export function useBulkWhatsAppCampaign({ recipients = [] }: { recipients?: BulkEmailRecipient[] }) {
    const [allRecipients, setAllRecipients] = useState<BulkEmailRecipient[]>(() =>
        buildWhatsAppRecipients(recipients),
    );

    const [searchQuery, setSearchQuery] = useState('');
    const [activeFilter, setActiveFilter] = useState<RecipientFilter>('all');
    const [previewRecipientId, setPreviewRecipientId] = useState<number | null>(() => {
        return allRecipients.find((r) => r.status === 'ready')?.id ?? allRecipients[0]?.id ?? null;
    });

    const [selectedTemplateName, setSelectedTemplateName] = useState<string>('');
    const [isDirty, setIsDirty] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);

    const toggleSelected = useCallback((id: number) => {
        setAllRecipients((prev) =>
            prev.map((r) => {
                if (r.id !== id) return r;
                const nextSelected = !r.selected;
                if (!nextSelected) {
                    return { ...r, selected: false, status: 'skipped' };
                }
                const classification = resolvePhoneClassificationForRecipient(r, prev);
                return {
                    ...r,
                    selected: true,
                    status: classification.status,
                    duplicate_of: classification.duplicate_of ?? null,
                };
            }),
        );
        setIsDirty(true);
    }, []);

    const removeRecipient = useCallback((id: number) => {
        setAllRecipients((prev) => prev.filter((r) => r.id !== id));
        setIsDirty(true);
        if (previewRecipientId === id) {
            setPreviewRecipientId(null);
        }
    }, [previewRecipientId]);

    const selectAllVisible = useCallback(() => {
        setAllRecipients((prev) => {
            const q = searchQuery.trim().toLowerCase();
            return prev.map((r) => {
                const matchesSearch =
                    !q ||
                    r.full_name.toLowerCase().includes(q) ||
                    (r.phone || '').toLowerCase().includes(q);
                if (!matchesSearch) return r;
                const classification = resolvePhoneClassificationForRecipient(r, prev);
                return {
                    ...r,
                    selected: true,
                    status: classification.status,
                    duplicate_of: classification.duplicate_of ?? null,
                };
            });
        });
        setIsDirty(true);
    }, [searchQuery]);

    const filteredRecipients = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return allRecipients.filter((recipient) => {
            const matchesSearch =
                !q ||
                recipient.full_name.toLowerCase().includes(q) ||
                (recipient.phone || '').toLowerCase().includes(q);
            const matchesFilter = matchesRecipientFilter(recipient, activeFilter);
            return matchesSearch && matchesFilter;
        });
    }, [allRecipients, searchQuery, activeFilter]);

    const stats = useMemo(() => {
        const selected = allRecipients.filter((r) => r.selected).length;
        const ready = allRecipients.filter((r) => r.selected && r.status === 'ready').length;
        const skipped = allRecipients.filter((r) => r.status === 'skipped').length;
        const missingPhone = allRecipients.filter((r) => r.status === 'missing_phone').length;
        const invalidPhone = allRecipients.filter((r) => r.status === 'invalid_phone').length;
        const duplicate = allRecipients.filter((r) => r.status === 'duplicate').length;
        return { selected, ready, skipped, missingPhone, invalidPhone, duplicate };
    }, [allRecipients]);

    const previewRecipient = useMemo(() => {
        if (previewRecipientId) {
            return allRecipients.find((r) => r.id === previewRecipientId) || null;
        }
        return null;
    }, [allRecipients, previewRecipientId]);

    const restoreDraft = useCallback(() => {
        setIsDirty(false);
    }, []);

    const commitBaseline = useCallback(() => {
        setIsDirty(false);
    }, []);

    return {
        allRecipients,
        filteredRecipients,
        searchQuery,
        setSearchQuery,
        activeFilter,
        setActiveFilter,
        previewRecipientId,
        setPreviewRecipientId,
        stats,
        previewRecipient,
        selectedTemplateName,
        setSelectedTemplateName,
        toggleSelected,
        removeRecipient,
        selectAllVisible,
        isDirty,
        restoreDraft,
        commitBaseline,
        reportOpen,
        setReportOpen,
    };
}
