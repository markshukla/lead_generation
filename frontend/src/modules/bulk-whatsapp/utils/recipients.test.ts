import { describe, expect, it } from 'vitest';
import type { BulkEmailRecipientInput } from '@/modules/bulk-email/types';
import {
    classifyPhone,
    derivePhoneStatus,
    normalizePhoneKey,
    resolvePhoneClassificationForRecipient,
    whatsappRecipientsFromInputs,
} from '@/modules/bulk-whatsapp/utils/recipients';

describe('normalizePhoneKey', () => {
    it('normalizes valid numbers to E.164', () => {
        expect(normalizePhoneKey('+91 9876543210')).toBe('+919876543210');
    });

    it('treats differently formatted numbers as the same key', () => {
        expect(normalizePhoneKey('+919876543210')).toBe(normalizePhoneKey('+91 9876543210'));
    });
});

describe('classifyPhone / derivePhoneStatus', () => {
    it('returns missing_phone when phone is empty', () => {
        const firstByKey = new Map();
        expect(classifyPhone(null, firstByKey, { id: 1, full_name: 'A', phone: null, email: null }).status).toBe(
            'missing_phone',
        );
        expect(classifyPhone('   ', firstByKey, { id: 1, full_name: 'A', phone: '   ', email: null }).status).toBe(
            'missing_phone',
        );
    });

    it('returns invalid_phone for malformed numbers', () => {
        const firstByKey = new Map();
        expect(classifyPhone('123', firstByKey, { id: 1, full_name: 'A', phone: '123', email: null }).status).toBe(
            'invalid_phone',
        );
        expect(
            classifyPhone('not-a-phone', firstByKey, { id: 1, full_name: 'A', phone: 'not-a-phone', email: null }).status,
        ).toBe('invalid_phone');
    });

    it('returns ready for the first valid phone', () => {
        const seen = new Set<string>();
        expect(derivePhoneStatus('+919876543210', seen)).toBe('ready');
    });

    it('returns duplicate for repeated valid phones', () => {
        const seen = new Set<string>();
        expect(derivePhoneStatus('+919876543210', seen)).toBe('ready');
        expect(derivePhoneStatus('+91 9876543210', seen)).toBe('duplicate');
    });

    it('does not mark different phone numbers as duplicate', () => {
        const firstByKey = new Map();
        const ownerA = { id: 1, full_name: 'Rahul', phone: '+919876543210', email: null };
        const ownerB = { id: 2, full_name: 'Dhiraj', phone: '+919651759136', email: null };
        expect(classifyPhone('+919876543210', firstByKey, ownerA).status).toBe('ready');
        expect(classifyPhone('+919651759136', firstByKey, ownerB).status).toBe('ready');
    });
});

describe('whatsappRecipientsFromInputs', () => {
    const baseInput = (overrides: Partial<BulkEmailRecipientInput> = {}): BulkEmailRecipientInput => ({
        id: 1,
        full_name: 'Ada Lovelace',
        primary_email: 'ada@example.com',
        phone: '+919876543210',
        candidate_status: 'new',
        ...overrides,
    });

    it('marks valid unique phones as ready and selected', () => {
        const [recipient] = whatsappRecipientsFromInputs([baseInput()]);
        expect(recipient.status).toBe('ready');
        expect(recipient.selected).toBe(true);
        expect(recipient.duplicate_of).toBeNull();
    });

    it('marks missing phones as missing_phone and not selected', () => {
        const [recipient] = whatsappRecipientsFromInputs([baseInput({ phone: null })]);
        expect(recipient.status).toBe('missing_phone');
        expect(recipient.selected).toBe(false);
    });

    it('marks invalid phones as invalid_phone and not selected', () => {
        const [recipient] = whatsappRecipientsFromInputs([baseInput({ phone: '123' })]);
        expect(recipient.status).toBe('invalid_phone');
        expect(recipient.selected).toBe(false);
    });

    it('marks duplicate phones after the first occurrence and references the first candidate', () => {
        const recipients = whatsappRecipientsFromInputs([
            baseInput({ id: 1, full_name: 'Rahul Sharma', phone: '+919876543210' }),
            baseInput({
                id: 2,
                full_name: 'Amit Kumar',
                phone: '+91 9876543210',
                primary_email: 'amit@example.com',
            }),
        ]);
        expect(recipients[0].status).toBe('ready');
        expect(recipients[0].duplicate_of).toBeNull();
        expect(recipients[1].status).toBe('duplicate');
        expect(recipients[1].selected).toBe(true);
        expect(recipients[1].duplicate_of).toEqual({
            id: 1,
            full_name: 'Rahul Sharma',
            phone: '+919876543210',
            email: 'ada@example.com',
            linkedin_url: null,
        });
    });

    it('includes linkedin_url on duplicate_of when available', () => {
        const recipients = whatsappRecipientsFromInputs([
            baseInput({
                id: 1,
                full_name: 'Rahul Sharma',
                phone: '+919876543210',
                linkedin_url: 'https://linkedin.com/in/rahul',
            }),
            baseInput({ id: 2, full_name: 'Amit Kumar', phone: '+919876543210' }),
        ]);
        expect(recipients[1].duplicate_of?.linkedin_url).toBe('https://linkedin.com/in/rahul');
    });
});

describe('resolvePhoneClassificationForRecipient', () => {
    it('resolves duplicate against the earliest non-skipped match in list order', () => {
        const all = [
            {
                id: 1,
                full_name: 'Rahul Sharma',
                phone: '+919876543210',
                email: 'rahul@example.com',
                linkedin_url: null,
                status: 'ready' as const,
            },
            {
                id: 2,
                full_name: 'Dhiraj Pandey',
                phone: '+919651759136',
                email: 'dhiraj@example.com',
                linkedin_url: null,
                status: 'ready' as const,
            },
            {
                id: 3,
                full_name: 'Amit Kumar',
                phone: '+919876543210',
                email: 'amit@example.com',
                linkedin_url: null,
                status: 'duplicate' as const,
            },
        ];

        const classification = resolvePhoneClassificationForRecipient(all[2], all);
        expect(classification.status).toBe('duplicate');
        expect(classification.duplicate_of?.full_name).toBe('Rahul Sharma');
        expect(classification.duplicate_of?.phone).toBe('+919876543210');
    });
});
