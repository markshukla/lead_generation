import { describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';
import { useBulkWhatsAppCampaign } from '@/modules/bulk-whatsapp/hooks/useBulkWhatsAppCampaign';

function makeRecipient(overrides: Partial<BulkEmailRecipient> & Pick<BulkEmailRecipient, 'id'>): BulkEmailRecipient {
    return {
        id: overrides.id,
        full_name: overrides.full_name ?? `Candidate ${overrides.id}`,
        job_title: overrides.job_title ?? 'Engineer',
        company_name: overrides.company_name ?? 'Acme',
        email: overrides.email ?? null,
        phone: overrides.phone ?? null,
        linkedin_url: overrides.linkedin_url ?? null,
        candidate_status: overrides.candidate_status ?? 'new',
        status: overrides.status ?? 'ready',
        resume_attached: overrides.resume_attached ?? false,
        email_valid: overrides.email_valid ?? false,
        shortlisted: overrides.shortlisted ?? true,
        selected: overrides.selected ?? true,
        duplicate_of: overrides.duplicate_of ?? null,
        candidate_coordinator: overrides.candidate_coordinator ?? null,
        candidate_coordinator_id: overrides.candidate_coordinator_id ?? null,
    };
}

describe('useBulkWhatsAppCampaign filters', () => {
    const seedRecipients: BulkEmailRecipient[] = [
        makeRecipient({ id: 1, full_name: 'Ready One', phone: '+919111111111', status: 'ready' }),
        makeRecipient({ id: 2, full_name: 'Missing Phone', phone: null, status: 'missing_phone', selected: false }),
        makeRecipient({ id: 3, full_name: 'Invalid Phone', phone: '123', status: 'invalid_phone', selected: false }),
        makeRecipient({ id: 4, full_name: 'Duplicate Phone', phone: '+91 9876543210', status: 'duplicate', selected: true }),
    ];

    it('filters missing_phone recipients', () => {
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients: seedRecipients }));
        act(() => {
            result.current.setActiveFilter('missing_phone');
        });
        expect(result.current.filteredRecipients).toHaveLength(1);
        expect(result.current.filteredRecipients[0].id).toBe(2);
    });

    it('filters ready recipients by status', () => {
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients: seedRecipients }));
        act(() => {
            result.current.setActiveFilter('ready');
        });
        expect(result.current.filteredRecipients.map((r) => r.id)).toEqual([1]);
    });

    it('filters invalid_phone and duplicate recipients', () => {
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients: seedRecipients }));

        act(() => {
            result.current.setActiveFilter('invalid_phone');
        });
        expect(result.current.filteredRecipients.map((r) => r.id)).toEqual([3]);

        act(() => {
            result.current.setActiveFilter('duplicate');
        });
        expect(result.current.filteredRecipients.map((r) => r.id)).toEqual([4]);
    });

    it('searches by phone substring', () => {
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients: seedRecipients }));
        act(() => {
            result.current.setSearchQuery('987654');
        });
        expect(result.current.filteredRecipients.map((r) => r.id).sort()).toEqual([4]);
    });

    it('sets skipped on deselect and restores phone status on re-select', () => {
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients: seedRecipients }));

        act(() => {
            result.current.toggleSelected(1);
        });
        expect(result.current.allRecipients.find((r) => r.id === 1)?.status).toBe('skipped');
        expect(result.current.allRecipients.find((r) => r.id === 1)?.selected).toBe(false);

        act(() => {
            result.current.toggleSelected(1);
        });
        expect(result.current.allRecipients.find((r) => r.id === 1)?.status).toBe('ready');
        expect(result.current.allRecipients.find((r) => r.id === 1)?.selected).toBe(true);
    });

    it('keeps duplicate_of pointing at the first matching candidate', () => {
        const recipients: BulkEmailRecipient[] = [
            makeRecipient({ id: 1, full_name: 'Rahul Sharma', phone: '+919876543210', status: 'ready' }),
            makeRecipient({
                id: 2,
                full_name: 'Amit Kumar',
                phone: '+919876543210',
                status: 'duplicate',
                duplicate_of: {
                    id: 1,
                    full_name: 'Rahul Sharma',
                    phone: '+919876543210',
                    email: null,
                },
            }),
        ];
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients }));

        act(() => {
            result.current.setActiveFilter('duplicate');
        });
        const duplicate = result.current.filteredRecipients[0];
        expect(duplicate.full_name).toBe('Amit Kumar');
        expect(duplicate.duplicate_of?.full_name).toBe('Rahul Sharma');
        expect(duplicate.duplicate_of?.phone).toBe('+919876543210');
    });

    it('reports phone issue counts in stats', () => {
        const { result } = renderHook(() => useBulkWhatsAppCampaign({ recipients: seedRecipients }));
        expect(result.current.stats.missingPhone).toBe(1);
        expect(result.current.stats.invalidPhone).toBe(1);
        expect(result.current.stats.duplicate).toBe(1);
        expect(result.current.stats.ready).toBe(1);
    });
});
