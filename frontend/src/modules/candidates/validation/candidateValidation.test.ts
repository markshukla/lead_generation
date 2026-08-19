import { describe, expect, it } from 'vitest';
import type { CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import {
    SECONDARY_EMAIL_ALREADY_LISTED_MESSAGE,
    SECONDARY_EMAIL_MATCHES_PRIMARY_MESSAGE,
    validateCandidateForm,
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
});
