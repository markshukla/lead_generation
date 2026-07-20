import { describe, expect, it } from 'vitest';
import {
    createLaunchConfig,
    recipientsFromInputs,
} from '@/modules/bulk-email/utils/recipients';
import { computeCampaignStats } from '@/modules/bulk-email/utils/campaignUtils';
import type { AttachmentOption, BulkEmailRecipientInput } from '@/modules/bulk-email/types';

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
    it('computes validation stats for selected recipients', () => {
        const recipients = recipientsFromInputs([
            { id: 1, full_name: 'Ready', primary_email: 'ready@example.com' },
            { id: 2, full_name: 'Missing', primary_email: null },
        ]);
        const attachmentOptions: AttachmentOption[] = [
            { id: 'resume', label: 'Resume', sizeMb: 1.2 },
        ];
        const stats = computeCampaignStats(recipients, attachmentOptions, new Set(['resume']), [], {
            max_file_size_mb: 10,
            max_total_size_mb: 25,
            max_file_size_bytes: 10 * 1024 * 1024,
            max_total_size_bytes: 25 * 1024 * 1024,
            allowed_extensions: ['pdf'],
        });
        expect(stats.selected).toBe(1);
        expect(stats.missingEmail).toBe(1);
        expect(stats.willSend).toBe(1);
        expect(stats.attachments).toBe(1);
        expect(stats.estimatedSizeMb).toBe(1.2);
        expect(stats.customAttachmentCount).toBe(0);
    });
});
