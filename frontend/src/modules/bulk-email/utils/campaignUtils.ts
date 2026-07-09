import type { BulkEmailJobContext, BulkEmailRecipient, CampaignStats, MergeContext } from '@/modules/bulk-email/types';
import { MOCK_ATTACHMENTS } from '@/modules/bulk-email/data/mockAttachments';

const MERGE_PATTERN = /\{\{(\w+)\}\}/g;

export function defaultMergeContext(
    recipient: BulkEmailRecipient,
    jobContext?: BulkEmailJobContext | null,
): MergeContext {
    return {
        candidate_name: recipient.full_name,
        candidate_email: recipient.email || '',
        candidate_phone: recipient.phone || '',
        job_title: jobContext?.jobTitle || recipient.job_title,
        job_location: jobContext?.jobLocation || 'Bengaluru, India',
        salary: '₹18–22 LPA',
        company_name: jobContext?.companyName || recipient.company_name,
        company_website: 'https://company.example.com',
        recruiter_name: 'Anita Sharma',
        recruiter_email: 'anita.sharma@company.com',
        interview_date: 'March 18, 2026',
        interview_time: '3:00 PM IST',
        meeting_link: 'https://meet.example.com/interview',
        joining_date: 'April 1, 2026',
        offer_amount: '₹20 LPA',
    };
}

export function applyMergeTags(content: string, context: MergeContext): string {
    return content.replace(MERGE_PATTERN, (_match, key: string) => {
        const value = context[key as keyof MergeContext];
        return value != null && String(value).trim() !== '' ? String(value) : _match;
    });
}

export function stripHtml(html: string): string {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function computeCampaignStats(
    recipients: BulkEmailRecipient[],
    checkedAttachmentIds: Set<string>,
): CampaignStats {
    const selected = recipients.filter((r) => r.selected).length;
    const ready = recipients.filter((r) => r.selected && r.status === 'ready').length;
    const skipped = recipients.filter((r) => r.selected && r.status === 'skipped').length;
    const missingEmail = recipients.filter((r) => r.status === 'missing_email').length;
    const duplicate = recipients.filter((r) => r.status === 'duplicate').length;
    const invalidEmail = recipients.filter((r) => r.status === 'invalid_email').length;
    const attachments = checkedAttachmentIds.size;
    const estimatedSizeMb = MOCK_ATTACHMENTS.filter((a) => checkedAttachmentIds.has(a.id)).reduce(
        (sum, item) => sum + item.sizeMb,
        0,
    );
    const willSend = recipients.filter((r) => r.selected && r.status === 'ready').length;

    return {
        selected,
        ready,
        skipped,
        missingEmail,
        duplicate,
        invalidEmail,
        attachments,
        estimatedSizeMb: Math.round(estimatedSizeMb * 10) / 10,
        willSend,
    };
}

export function matchesRecipientFilter(
    recipient: BulkEmailRecipient,
    filter: string,
): boolean {
    if (filter === 'all') return true;
    if (filter === 'selected') return recipient.selected;
    return recipient.status === filter;
}
