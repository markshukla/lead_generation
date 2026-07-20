import { recipientsFromInputs } from '@/modules/bulk-email/utils/recipients';
import type { BulkEmailRecipient, BulkEmailRecipientInput } from '@/modules/bulk-email/types';

const STORAGE_KEY = 'bulk-email-campaign-recipients';
const ACTIVE_BATCH_KEY = 'bulk-email-active-batch-id';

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

function navigationPayloadToInputs(payload: NavigationRecipientPayload[]): BulkEmailRecipientInput[] {
    return payload.map((row) => ({
        id: row.id,
        full_name: row.full_name,
        primary_email: row.primary_email ?? null,
        phone: row.phone ?? null,
        job_title: row.job_title,
        company_name: row.company_name,
        candidate_status: row.status,
        resume: row.resume ?? null,
    }));
}

export function storeBulkEmailRecipients(payload: NavigationRecipientPayload[]): void {
    if (typeof window === 'undefined') return;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export function loadInitialRecipients(): BulkEmailRecipient[] {
    if (typeof window === 'undefined') return [];
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as NavigationRecipientPayload[];
        if (!Array.isArray(parsed) || parsed.length === 0) return [];
        return recipientsFromInputs(navigationPayloadToInputs(parsed));
    } catch {
        return [];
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
    ccAddresses?: string[];
    bccAddresses?: string[];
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

export function storeActiveBulkEmailBatchId(batchId: number): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(ACTIVE_BATCH_KEY, String(batchId));
}

export function loadActiveBulkEmailBatchId(): number | null {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(ACTIVE_BATCH_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
}

export function clearActiveBulkEmailBatchId(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(ACTIVE_BATCH_KEY);
}
