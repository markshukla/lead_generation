import { describe, expect, it } from 'vitest';
import {
    addEmailsToList,
    formatAddressList,
    parseEmailTokens,
    validateEmailAddressList,
} from '@/modules/bulk-email/utils/bulkEmailAddressValidation';

describe('bulkEmailAddressValidation', () => {
    it('parses comma, semicolon, and whitespace separated tokens', () => {
        expect(parseEmailTokens('a@example.com, b@example.com; c@example.com')).toEqual([
            'a@example.com',
            'b@example.com',
            'c@example.com',
        ]);
    });

    it('deduplicates and normalizes addresses', () => {
        const result = validateEmailAddressList(
            ['Manager@Company.com', 'manager@company.com', 'hr@company.com'],
            20,
            'CC',
        );
        expect(result).toEqual({
            ok: true,
            normalized: ['manager@company.com', 'hr@company.com'],
        });
    });

    it('rejects invalid emails', () => {
        const result = validateEmailAddressList(['not-an-email'], 20, 'CC');
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain('Invalid CC email');
        }
    });

    it('rejects over max recipients', () => {
        const result = validateEmailAddressList(
            ['a@example.com', 'b@example.com', 'c@example.com'],
            2,
            'BCC',
        );
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain('Maximum 2 BCC recipients');
        }
    });

    it('adds emails from raw input and removes duplicates', () => {
        const result = addEmailsToList(
            ['manager@company.com'],
            'manager@company.com, audit@company.com',
            20,
            'CC',
        );
        expect(result).toEqual({
            ok: true,
            normalized: ['manager@company.com', 'audit@company.com'],
            addresses: ['manager@company.com', 'audit@company.com'],
        });
    });

    it('formats empty address lists as dash', () => {
        expect(formatAddressList([])).toBe('—');
        expect(formatAddressList(['a@example.com'])).toBe('a@example.com');
    });
});
