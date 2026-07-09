import { MOCK_RECIPIENTS, recipientFromNavigationPayload } from '@/modules/bulk-email/data/mockRecipients';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';

const STORAGE_KEY = 'bulk-email-campaign-recipients';

export type NavigationRecipientPayload = {
    id: number;
    full_name: string;
    primary_email?: string | null;
    phone?: string | null;
    job_title?: string;
    company_name?: string;
    status?: string;
    resume?: string | null;
};

export function storeBulkEmailRecipients(payload: NavigationRecipientPayload[]): void {
    if (typeof window === 'undefined') return;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export function loadInitialRecipients(): BulkEmailRecipient[] {
    if (typeof window === 'undefined') return MOCK_RECIPIENTS;
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return MOCK_RECIPIENTS;
    try {
        const parsed = JSON.parse(raw) as NavigationRecipientPayload[];
        if (!Array.isArray(parsed) || parsed.length === 0) return MOCK_RECIPIENTS;
        return recipientFromNavigationPayload(parsed);
    } catch {
        return MOCK_RECIPIENTS;
    }
}

export function clearStoredRecipients(): void {
    if (typeof window === 'undefined') return;
    sessionStorage.removeItem(STORAGE_KEY);
}

const DRAFT_KEY = 'bulk-email-campaign-draft';

export type BulkEmailDraft = {
    templateId: string;
    subject: string;
    bodyHtml: string;
    fromAccountId: string;
    checkedAttachments: string[];
};

export function saveBulkEmailDraft(draft: BulkEmailDraft): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export function loadBulkEmailDraft(): BulkEmailDraft | null {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    try {
        return JSON.parse(raw) as BulkEmailDraft;
    } catch {
        return null;
    }
}
