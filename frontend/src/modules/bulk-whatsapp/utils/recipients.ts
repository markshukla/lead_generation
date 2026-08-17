import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type {
    BulkEmailRecipient,
    BulkEmailRecipientInput,
    DuplicatePhoneMatch,
    RecipientStatus,
} from '@/modules/bulk-email/types';
import {
    DEFAULT_PHONE_REGION,
    isValidPhoneIfPresent,
} from '@/modules/candidates/validation/candidateValidation';

export type PhoneClassification = {
    status: RecipientStatus;
    duplicate_of?: DuplicatePhoneMatch | null;
};

export function normalizePhoneKey(phone: string): string {
    const parsed = parsePhoneNumberFromString(phone.trim(), DEFAULT_PHONE_REGION);
    if (parsed?.isValid()) {
        return parsed.number;
    }
    return phone.replace(/\D/g, '');
}

function toPhoneOwner(
    row: Pick<BulkEmailRecipient, 'id' | 'full_name' | 'phone' | 'email' | 'linkedin_url'>,
): DuplicatePhoneMatch {
    return {
        id: row.id,
        full_name: row.full_name,
        phone: row.phone,
        email: row.email ?? null,
        linkedin_url: row.linkedin_url ?? null,
    };
}

export function classifyPhone(
    phone: string | null,
    firstByKey: Map<string, DuplicatePhoneMatch>,
    owner: DuplicatePhoneMatch,
): PhoneClassification {
    const trimmed = phone?.trim() || null;
    if (!trimmed) return { status: 'missing_phone' };
    if (!isValidPhoneIfPresent(trimmed)) return { status: 'invalid_phone' };
    const key = normalizePhoneKey(trimmed);
    const existing = firstByKey.get(key);
    if (existing) {
        return { status: 'duplicate', duplicate_of: existing };
    }
    firstByKey.set(key, owner);
    return { status: 'ready' };
}

/** @deprecated Prefer classifyPhone for duplicate-of tracking. */
export function derivePhoneStatus(phone: string | null, seenPhones: Set<string>): RecipientStatus {
    const firstByKey = new Map<string, DuplicatePhoneMatch>();
    for (const key of seenPhones) {
        firstByKey.set(key, { id: 0, full_name: '', phone: key, email: null });
    }
    const result = classifyPhone(phone, firstByKey, { id: 0, full_name: '', phone, email: null });
    if (result.status === 'ready' && phone?.trim() && isValidPhoneIfPresent(phone.trim())) {
        seenPhones.add(normalizePhoneKey(phone.trim()));
    }
    return result.status;
}

export function buildFirstPhoneOwnerMap(
    recipients: Pick<BulkEmailRecipient, 'id' | 'phone' | 'full_name' | 'email' | 'linkedin_url' | 'status'>[],
    excludeId?: number,
): Map<string, DuplicatePhoneMatch> {
    const firstByKey = new Map<string, DuplicatePhoneMatch>();
    for (const row of recipients) {
        if (excludeId != null && row.id === excludeId) continue;
        if (row.status === 'skipped') continue;
        const phone = row.phone?.trim();
        if (!phone || !isValidPhoneIfPresent(phone)) continue;
        const key = normalizePhoneKey(phone);
        if (!firstByKey.has(key)) {
            firstByKey.set(key, toPhoneOwner(row));
        }
    }
    return firstByKey;
}

export function resolvePhoneClassificationForRecipient(
    recipient: Pick<BulkEmailRecipient, 'id' | 'phone' | 'full_name' | 'email' | 'linkedin_url'>,
    allRecipients: Pick<BulkEmailRecipient, 'id' | 'phone' | 'full_name' | 'email' | 'linkedin_url' | 'status'>[],
): PhoneClassification {
    const firstByKey = buildFirstPhoneOwnerMap(allRecipients, recipient.id);
    return classifyPhone(recipient.phone, firstByKey, toPhoneOwner(recipient));
}

/** @deprecated Prefer resolvePhoneClassificationForRecipient. */
export function resolvePhoneStatusForRecipient(
    recipient: Pick<BulkEmailRecipient, 'id' | 'phone'>,
    allRecipients: Pick<BulkEmailRecipient, 'id' | 'phone' | 'status'>[],
): RecipientStatus {
    return resolvePhoneClassificationForRecipient(
        {
            id: recipient.id,
            phone: recipient.phone,
            full_name: '',
            email: null,
        },
        allRecipients.map((row) => ({
            ...row,
            full_name: '',
            email: null,
        })),
    ).status;
}

export function whatsappRecipientsFromInputs(
    inputs: BulkEmailRecipientInput[],
): BulkEmailRecipient[] {
    const firstByKey = new Map<string, DuplicatePhoneMatch>();
    const defaultJobTitle = 'Open Role';
    const defaultCompany = 'Company';

    return inputs.map((row) => {
        const phone = row.phone?.trim() || null;
        const fullName = row.full_name?.trim() || `Candidate ${row.id}`;
        const email = row.primary_email?.trim() || null;
        const linkedinUrl = row.linkedin_url?.trim() || null;
        const owner: DuplicatePhoneMatch = {
            id: row.id,
            full_name: fullName,
            phone,
            email,
            linkedin_url: linkedinUrl,
        };
        const { status, duplicate_of } = classifyPhone(phone, firstByKey, owner);
        const candidateStatus = row.candidate_status?.trim() || 'New';

        return {
            id: row.id,
            full_name: fullName,
            job_title: row.job_title?.trim() || defaultJobTitle,
            company_name: row.company_name?.trim() || defaultCompany,
            email,
            phone,
            linkedin_url: linkedinUrl,
            candidate_status: candidateStatus,
            status,
            duplicate_of: duplicate_of ?? null,
            resume_attached: Boolean(row.resume),
            email_valid: Boolean(email),
            shortlisted: row.shortlisted ?? true,
            selected: status === 'ready' || status === 'duplicate',
            candidate_coordinator: row.candidate_coordinator ?? null,
            candidate_coordinator_id: row.candidate_coordinator_id ?? row.candidate_coordinator?.id ?? null,
        };
    });
}
