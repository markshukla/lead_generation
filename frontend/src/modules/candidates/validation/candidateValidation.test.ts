import { describe, expect, it } from 'vitest';
import type { CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import {
    INVALID_EMAIL_MESSAGE,
    PRIMARY_EMAIL_MATCHES_SECONDARY_MESSAGE,
    SECONDARY_EMAIL_ALREADY_LISTED_MESSAGE,
    SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE,
    isValidEmail,
    validateCandidateForm,
    validateLiveEmailFields,
    validatePrimaryEmailCrossField,
    validatePrimaryEmailFormat,
    validateSecondaryEmailCandidate,
} from '@/modules/candidates/validation/candidateValidation';

function baseForm(overrides: Partial<CreateCandidatePayload> = {}): CreateCandidatePayload {
    return {
        full_name: 'Jane Doe',
        primary_email: 'primary@example.com',
        secondary_emails: [],
        ...overrides,
    };
}

const VALID_EMAILS = [
    'name@example.com',
    'name@example.co.uk',
    'user@mail.company.co.uk',
    'ram@gmail.com',
];

const INVALID_EMAILS = ['name@example.co0m', 'name@example.123', 'name@example.c', 'ram@gmail.co0m'];

describe('isValidEmail TLD rule', () => {
    it.each(VALID_EMAILS)('accepts %s', (email) => {
        expect(isValidEmail(email)).toBe(true);
        expect(validatePrimaryEmailFormat(email)).toBeUndefined();
    });

    it.each(INVALID_EMAILS)('rejects %s', (email) => {
        expect(isValidEmail(email)).toBe(false);
        expect(validatePrimaryEmailFormat(email)).toBe(INVALID_EMAIL_MESSAGE);
    });
});

describe('validateSecondaryEmailCandidate', () => {
    it('returns primary-match error when secondary equals primary', () => {
        expect(
            validateSecondaryEmailCandidate('test@gmail.com', 'test@gmail.com', []),
        ).toBe(SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE);
    });

    it('matches primary case-insensitively', () => {
        expect(
            validateSecondaryEmailCandidate('Test@Gmail.com', 'test@gmail.com', []),
        ).toBe(SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE);
    });

    it('returns already-listed error for duplicate secondary', () => {
        expect(
            validateSecondaryEmailCandidate('alt@example.com', 'primary@example.com', [
                'alt@example.com',
            ]),
        ).toBe(SECONDARY_EMAIL_ALREADY_LISTED_MESSAGE);
    });

    it('returns undefined for a valid new secondary email', () => {
        expect(
            validateSecondaryEmailCandidate('alt@example.com', 'primary@example.com', []),
        ).toBeUndefined();
    });

    it('returns format error for invalid TLD', () => {
        expect(
            validateSecondaryEmailCandidate('alt@example.co0m', 'primary@example.com', []),
        ).toBe(INVALID_EMAIL_MESSAGE);
    });
});

describe('validateCandidateForm secondary email cross-field checks', () => {
    it('flags secondary_emails when a chip equals primary', () => {
        const errs = validateCandidateForm(
            baseForm({
                primary_email: 'test@gmail.com',
                secondary_emails: ['test@gmail.com'],
            }),
            '',
        );
        expect(errs.secondary_emails).toBe(SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE);
    });

    it('flags secondary_emails case-insensitively', () => {
        const errs = validateCandidateForm(
            baseForm({
                primary_email: 'Test@Gmail.com',
                secondary_emails: ['test@gmail.com'],
            }),
            '',
        );
        expect(errs.secondary_emails).toBe(SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE);
    });

    it('flags pending secondary input matching primary', () => {
        const errs = validateCandidateForm(
            baseForm({ primary_email: 'test@gmail.com' }),
            'test@gmail.com',
        );
        expect(errs.secondary_email_input).toBe(SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE);
    });

    it('does not flag secondary_emails when emails differ', () => {
        const errs = validateCandidateForm(
            baseForm({
                primary_email: 'primary@example.com',
                secondary_emails: ['alt@example.com'],
            }),
            '',
        );
        expect(errs.secondary_emails).toBeUndefined();
    });

    it('flags primary_email when it matches a listed secondary email', () => {
        const errs = validateCandidateForm(
            baseForm({
                primary_email: 'alt@example.com',
                secondary_emails: ['alt@example.com'],
            }),
            '',
        );
        expect(errs.primary_email).toBe(PRIMARY_EMAIL_MATCHES_SECONDARY_MESSAGE);
    });

    it.each(INVALID_EMAILS)('blocks save for invalid primary email %s', (email) => {
        const errs = validateCandidateForm(baseForm({ primary_email: email }), '');
        expect(errs.primary_email).toBe(INVALID_EMAIL_MESSAGE);
    });

    it('blocks save for invalid pending secondary email', () => {
        const errs = validateCandidateForm(baseForm(), 'alt@example.co0m');
        expect(errs.secondary_email_input).toBeTruthy();
    });
});

describe('validateLiveEmailFields', () => {
    it('flags secondary input while typing when it matches primary', () => {
        const errs = validateLiveEmailFields(
            baseForm({ primary_email: 'test@gmail.com' }),
            'test@gmail.com',
        );
        expect(errs.secondary_email_input).toBe(SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE);
    });

    it('flags primary input while typing when it matches a secondary chip', () => {
        const errs = validateLiveEmailFields(
            baseForm({
                primary_email: 'test@gmail.com',
                secondary_emails: ['alt@example.com'],
            }),
            '',
        );
        expect(errs.primary_email).toBeUndefined();

        const matchingPrimary = validateLiveEmailFields(
            baseForm({
                primary_email: 'test@gmail.com',
                secondary_emails: ['test@gmail.com'],
            }),
            '',
        );
        expect(matchingPrimary.primary_email).toBe(PRIMARY_EMAIL_MATCHES_SECONDARY_MESSAGE);
    });

    it('clears cross-field errors when emails no longer match', () => {
        expect(
            validatePrimaryEmailCrossField('primary@example.com', ['alt@example.com']),
        ).toBeUndefined();
    });

    it.each(['ram@', 'ram@gmail.'])('does not show premature format error for incomplete %s', (email) => {
        const errs = validateLiveEmailFields(baseForm({ primary_email: email }), '');
        expect(errs.primary_email).toBeUndefined();
    });

    it('shows format error for complete invalid primary email', () => {
        const errs = validateLiveEmailFields(baseForm({ primary_email: 'ram@gmail.co0m' }), '');
        expect(errs.primary_email).toBe(INVALID_EMAIL_MESSAGE);
    });

    it('shows no format error for complete valid primary email', () => {
        const errs = validateLiveEmailFields(baseForm({ primary_email: 'ram@gmail.com' }), '');
        expect(errs.primary_email).toBeUndefined();
    });
});
