import { describe, expect, it } from 'vitest';
import type { BulkEmailRecipient } from '@/modules/bulk-email/types';
import { validateBulkEmailJoiningDates } from '@/modules/bulk-email/utils/joiningDateValidation';
import { todayDateInputValue } from '@/shared/validation/expectedJoiningDate';

function recipient(overrides: Partial<BulkEmailRecipient> = {}): BulkEmailRecipient {
    return {
        id: 1,
        full_name: 'Ada',
        job_title: 'Engineer',
        company_name: 'Acme',
        email: 'ada@example.com',
        phone: null,
        candidate_status: 'new',
        status: 'ready',
        resume_attached: false,
        email_valid: true,
        shortlisted: true,
        selected: true,
        ...overrides,
    };
}

describe('validateBulkEmailJoiningDates', () => {
    it('ignores unrelated historical dates', () => {
        const result = validateBulkEmailJoiningDates({
            subject: 'Hello',
            bodyHtml: '<p>Company was founded on 27/5/2010.</p>',
            recipients: [recipient({ expected_joining: '2010-01-01' })],
        });
        expect(result.ok).toBe(true);
    });

    it('blocks contextual past literal dates', () => {
        const result = validateBulkEmailJoiningDates({
            subject: 'Offer',
            bodyHtml: '<p>Expected joining: 27/5/2010</p>',
            recipients: [],
        });
        expect(result).toEqual({
            ok: false,
            message: 'Expected joining date in the email cannot be earlier than today.',
        });
    });

    it('allows contextual today literal dates', () => {
        const today = todayDateInputValue();
        const [year, month, day] = today.split('-');
        const result = validateBulkEmailJoiningDates({
            subject: 'Offer',
            bodyHtml: `<p>Expected joining: ${Number(day)}/${Number(month)}/${year}</p>`,
            recipients: [],
        });
        expect(result.ok).toBe(true);
    });

    it('blocks merge tag when expected_joining is missing', () => {
        const result = validateBulkEmailJoiningDates({
            subject: 'Offer',
            bodyHtml: '<p>{{joining_date}}</p>',
            recipients: [recipient({ expected_joining: null })],
        });
        expect(result).toEqual({
            ok: false,
            message: 'Expected joining must be today or later for: Ada',
        });
    });

    it('lists only invalid recipients for merge tag validation', () => {
        const tomorrow = todayDateInputValue(new Date(Date.now() + 24 * 60 * 60 * 1000));
        const result = validateBulkEmailJoiningDates({
            subject: 'Offer',
            bodyHtml: '<p>{{joining_date}}</p>',
            recipients: [
                recipient({ id: 1, full_name: 'Ada', expected_joining: tomorrow }),
                recipient({ id: 2, full_name: 'Bob', expected_joining: null }),
            ],
        });
        expect(result).toEqual({
            ok: false,
            message: 'Expected joining must be today or later for: Bob',
        });
    });
});
