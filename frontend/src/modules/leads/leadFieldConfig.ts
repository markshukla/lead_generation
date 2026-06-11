import {
    isValidPhoneIfPresent,
    PHONE_VALIDATION_MESSAGE,
} from '@/modules/candidates/validation/candidateValidation';
import type { LeadListItem, LeadWritePayload } from '@/modules/leads/services/leadsService';

export type LeadFieldType = 'text' | 'email' | 'tel' | 'select';
export type LeadFormField = keyof Pick<
    LeadWritePayload,
    'first_name' | 'last_name' | 'email' | 'phone' | 'role' | 'company_name' | 'status' | 'lead_source'
>;
export type InlineLeadField = 'first_name' | 'email' | 'company_name' | 'status' | 'lead_source';
export type LeadFormErrors = Partial<Record<LeadFormField | 'general', string>>;
export type InlineLeadDraft = Record<LeadFormField, string>;

export const LEAD_STATUS_OPTIONS = ['new', 'contacted', 'active', 'dormant', 'blocked'] as const;

export const LEAD_STATUS_LABELS: Record<(typeof LEAD_STATUS_OPTIONS)[number], string> = {
    new: 'New Contact',
    contacted: 'Contacted',
    active: 'Active (Sending Jobs)',
    dormant: 'Dormant',
    blocked: 'Blocked / Spam',
};

export const LEAD_STATUS_DROPDOWN_OPTIONS = LEAD_STATUS_OPTIONS.map((value) => ({
    value,
    label: LEAD_STATUS_LABELS[value],
}));
export const LEAD_SOURCE_OPTIONS = ['manual', 'linkedin', 'email', 'referral', 'job_portal', 'website', 'other'] as const;

export const leadFieldConfig = {
    first_name: {
        required: true,
        label: 'First Name',
        type: 'text',
        serializer: 'first_name',
    },
    last_name: {
        required: false,
        label: 'Last Name',
        type: 'text',
        serializer: 'last_name',
    },
    email: {
        required: true,
        label: 'Email',
        type: 'email',
        serializer: 'email',
    },
    phone: {
        required: false,
        label: 'Phone',
        type: 'tel',
        serializer: 'phone',
    },
    role: {
        required: false,
        label: 'Role',
        type: 'text',
        serializer: 'role',
    },
    company_name: {
        required: false,
        label: 'Company',
        type: 'text',
        serializer: 'company_name',
    },
    status: {
        required: false,
        label: 'Status',
        type: 'select',
        serializer: 'status',
        options: LEAD_STATUS_OPTIONS,
        defaultValue: 'new',
    },
    lead_source: {
        required: false,
        label: 'Source',
        type: 'select',
        serializer: 'lead_source',
        options: LEAD_SOURCE_OPTIONS,
        defaultValue: 'manual',
    },
} satisfies Record<
    LeadFormField,
    {
        required: boolean;
        label: string;
        type: LeadFieldType;
        serializer: LeadFormField;
        options?: readonly string[];
        defaultValue?: string;
    }
>;

export const leadModalFields = [
    'first_name',
    'last_name',
    'email',
    'phone',
    'role',
    'company_name',
    'status',
    'lead_source',
] as const satisfies readonly LeadFormField[];

export function isRequiredLeadField(field: LeadFormField): boolean {
    return leadFieldConfig[field].required;
}

export function normalizeLeadFieldValue(field: LeadFormField, value: unknown): string {
    const raw = String(value ?? '');
    if (leadFieldConfig[field].type === 'select') return raw || leadFieldConfig[field].defaultValue || '';
    return raw.trim();
}

export function normalizeLeadDraft(draft: Partial<InlineLeadDraft | LeadWritePayload>): Partial<Record<LeadFormField, string>> {
    const out: Partial<Record<LeadFormField, string>> = {};
    for (const field of leadModalFields) {
        out[field] = normalizeLeadFieldValue(field, draft[field]);
    }
    return out;
}

export function buildInlineLeadDraft(lead: LeadListItem): InlineLeadDraft {
    return {
        first_name: normalizeLeadFieldValue('first_name', lead.first_name),
        last_name: normalizeLeadFieldValue('last_name', lead.last_name),
        email: normalizeLeadFieldValue('email', lead.email),
        phone: normalizeLeadFieldValue('phone', lead.phone),
        role: normalizeLeadFieldValue('role', lead.role),
        company_name: normalizeLeadFieldValue('company_name', lead.company_name),
        status: normalizeLeadFieldValue('status', lead.status),
        lead_source: normalizeLeadFieldValue('lead_source', lead.lead_source),
    };
}

export function inlineFieldsForCell(field: InlineLeadField): LeadFormField[] {
    if (field === 'first_name') return ['first_name', 'last_name'];
    return [field];
}

export function buildLeadPatchPayload(
    original: Partial<InlineLeadDraft>,
    draft: Partial<InlineLeadDraft>,
    fields: LeadFormField[],
): LeadWritePayload {
    const payload: LeadWritePayload = {};
    for (const field of fields) {
        const before = normalizeLeadFieldValue(field, original[field]);
        const after = normalizeLeadFieldValue(field, draft[field]);
        if (before !== after) {
            payload[field] = after;
        }
    }
    return payload;
}

export function validateLeadFields(payload: Partial<LeadWritePayload>, fields: LeadFormField[]): LeadFormErrors {
    const errors: LeadFormErrors = {};
    for (const field of fields) {
        const value = normalizeLeadFieldValue(field, payload[field]);
        if (isRequiredLeadField(field) && !value) {
            errors[field] = `${leadFieldConfig[field].label} is required.`;
        }
    }
    const email = normalizeLeadFieldValue('email', payload.email);
    if (fields.includes('email') && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errors.email = 'Enter a valid email address.';
    }
    const phone = normalizeLeadFieldValue('phone', payload.phone);
    if (fields.includes('phone') && phone && !isValidPhoneIfPresent(phone)) {
        errors.phone = PHONE_VALIDATION_MESSAGE;
    }
    return errors;
}

export function hasLeadFieldErrors(errors: LeadFormErrors): boolean {
    return Object.keys(errors).length > 0;
}
