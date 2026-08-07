import { useCallback, useState, useMemo } from 'react';
import type { BulkEmailRecipient, RecipientFilter } from '@/modules/bulk-email/types';

export function useBulkWhatsAppCampaign({ recipients = [] }: { recipients?: BulkEmailRecipient[] }) {
    const [allRecipients, setAllRecipients] = useState<BulkEmailRecipient[]>(() => {
        // We ensure all candidates have a valid 'phone' before setting them as ready
        return recipients.map(r => ({
            ...r,
            selected: true, // Select all by default
            status: r.phone ? 'ready' : 'skipped', // We map skipped to missing phone internally here
        }));
    });

    const [searchQuery, setSearchQuery] = useState('');
    const [activeFilter, setActiveFilter] = useState<RecipientFilter>('all');
    const [previewRecipientId, setPreviewRecipientId] = useState<number | null>(() => {
        return allRecipients.find(r => r.phone)?.id || (allRecipients.length > 0 ? allRecipients[0].id : null);
    });

    const [selectedTemplateName, setSelectedTemplateName] = useState<string>('');
    const [isDirty, setIsDirty] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);

    const toggleSelected = useCallback((id: number) => {
        setAllRecipients(prev => prev.map(r => {
            if (r.id !== id) return r;
            const nextSelected = !r.selected;
            return {
                ...r,
                selected: nextSelected,
                status: nextSelected ? (r.phone ? 'ready' : 'skipped') : 'skipped',
            };
        }));
        setIsDirty(true);
    }, []);

    const removeRecipient = useCallback((id: number) => {
        setAllRecipients(prev => prev.filter(r => r.id !== id));
        setIsDirty(true);
        if (previewRecipientId === id) {
            setPreviewRecipientId(null);
        }
    }, [previewRecipientId]);

    const selectAllVisible = useCallback(() => {
        setAllRecipients(prev => prev.map(r => {
            const matchesSearch = !searchQuery || r.full_name.toLowerCase().includes(searchQuery.toLowerCase()) || r.phone?.includes(searchQuery);
            if (!matchesSearch) return r;
            return {
                ...r,
                selected: true,
                status: r.phone ? 'ready' : 'skipped',
            };
        }));
        setIsDirty(true);
    }, [searchQuery]);

    const filteredRecipients = useMemo(() => {
        let result = allRecipients;
        
        if (searchQuery) {
            const q = searchQuery.toLowerCase();
            result = result.filter(r => 
                r.full_name.toLowerCase().includes(q) || 
                r.phone?.includes(q)
            );
        }

        if (activeFilter === 'ready') result = result.filter(r => r.status === 'ready' && r.selected);
        if (activeFilter === 'selected') result = result.filter(r => r.selected);
        if (activeFilter === 'skipped') result = result.filter(r => !r.phone || !r.selected);
        
        return result;
    }, [allRecipients, searchQuery, activeFilter]);

    const stats = useMemo(() => {
        const selected = allRecipients.filter(r => r.selected).length;
        const ready = allRecipients.filter(r => r.selected && r.phone).length;
        const skipped = allRecipients.length - ready;
        return { selected, ready, skipped };
    }, [allRecipients]);

    const previewRecipient = useMemo(() => {
        if (previewRecipientId) {
            return allRecipients.find(r => r.id === previewRecipientId) || null;
        }
        return null;
    }, [allRecipients, previewRecipientId]);

    const restoreDraft = useCallback(() => {
        // Simplistic restore draft for whatsapp since it's just a template selection right now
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
