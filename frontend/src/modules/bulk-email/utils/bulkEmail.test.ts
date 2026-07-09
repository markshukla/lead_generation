import { describe, expect, it } from 'vitest';
import {
    createLaunchConfig,
    recipientsFromInputs,
} from '@/modules/bulk-email/utils/recipients';
import { applyMergeTags, computeCampaignStats } from '@/modules/bulk-email/utils/campaignUtils';
import { MOCK_EMAIL_TEMPLATES } from '@/modules/bulk-email/data/mockTemplates';
import type { BulkEmailRecipientInput } from '@/modules/bulk-email/types';

describe('bulk email recipients', () => {
    it('marks duplicate emails and keeps only the first ready recipient', () => {
        const inputs: BulkEmailRecipientInput[] = [
            { id: 1, full_name: 'Ada', primary_email: 'ada@example.com' },
            { id: 2, full_name: 'Bob', primary_email: 'ada@example.com' },
        ];
        const recipients = recipientsFromInputs(inputs);
        expect(recipients[0]?.status).toBe('ready');
        expect(recipients[1]?.status).toBe('duplicate');
    });

    it('builds launch config with stable session key', () => {
        const launch = createLaunchConfig(
            [{ id: 10, full_name: 'Casey', primary_email: 'casey@example.com' }],
            'candidates',
        );
        expect(launch.recipients).toHaveLength(1);
        expect(launch.sessionKey).toContain('candidates');
    });
});

describe('bulk email campaign utils', () => {
    it('applies template merge tags for preview rendering', () => {
        const template = MOCK_EMAIL_TEMPLATES.find((item) => item.id === 'shortlist');
        expect(template).toBeDefined();
        const merged = applyMergeTags(template!.subject, {
            candidate_name: 'Jordan Lee',
            candidate_email: 'jordan@example.com',
            candidate_phone: '',
            job_title: 'Backend Engineer',
            job_location: 'Remote',
            salary: '₹20 LPA',
            company_name: 'Acme Corp',
            company_website: 'https://acme.example.com',
            recruiter_name: 'Anita Sharma',
            recruiter_email: 'anita@acme.example.com',
            interview_date: 'Apr 1, 2026',
            interview_time: '2:00 PM',
            meeting_link: 'https://meet.example.com',
            joining_date: 'May 1, 2026',
            offer_amount: '₹20 LPA',
        });
        expect(merged).toContain('Backend Engineer');
        expect(merged).toContain('Acme Corp');
        expect(merged).not.toContain('{{job_title}}');
    });

    it('computes validation stats for selected recipients', () => {
        const recipients = recipientsFromInputs([
            { id: 1, full_name: 'Ready', primary_email: 'ready@example.com' },
            { id: 2, full_name: 'Missing', primary_email: null },
        ]);
        const stats = computeCampaignStats(recipients, new Set());
        expect(stats.selected).toBe(1);
        expect(stats.missingEmail).toBe(1);
        expect(stats.willSend).toBe(1);
    });
});
