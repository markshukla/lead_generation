import type { BulkEmailRecipient, RecipientStatus } from '@/modules/bulk-email/types';

const FIRST_NAMES = ['Raj', 'Priya', 'Amit', 'Sneha', 'Vikram', 'Anita', 'Rohan', 'Kavya', 'Arjun', 'Meera'];
const LAST_NAMES = ['Kumar', 'Sharma', 'Patel', 'Singh', 'Reddy', 'Iyer', 'Gupta', 'Nair', 'Das', 'Joshi'];
const JOBS = ['Azure Data Engineer', 'Senior React Developer', 'Product Manager', 'DevOps Engineer', 'QA Lead'];
const COMPANIES = ['Facebook', 'Google', 'Microsoft', 'Amazon', 'Netflix', 'Flipkart'];

function pick<T>(items: T[], index: number): T {
    return items[index % items.length];
}

function deriveStatus(email: string | null, seenEmails: Set<string>): RecipientStatus {
    if (!email) return 'missing_email';
    if (!email.includes('@') || email.endsWith('.invalid')) return 'invalid_email';
    const key = email.toLowerCase();
    if (seenEmails.has(key)) return 'duplicate';
    seenEmails.add(key);
    return 'ready';
}

export function createMockRecipients(total = 250): BulkEmailRecipient[] {
    const seen = new Set<string>();
    const rows: BulkEmailRecipient[] = [];

    for (let i = 0; i < total; i += 1) {
        const first = pick(FIRST_NAMES, i);
        const last = pick(LAST_NAMES, i + 3);
        const full_name = `${first} ${last}`;
        let email: string | null = `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;

        if (i % 47 === 0) email = null;
        if (i % 53 === 0 && email) email = `${first}.bad.invalid`;
        if (i % 61 === 0 && email) email = 'raj.kumar@example.com';

        const status = deriveStatus(email, seen);

        rows.push({
            id: i + 1,
            full_name,
            job_title: pick(JOBS, i),
            company_name: pick(COMPANIES, i + 1),
            email,
            phone: '+91 98765 43210',
            candidate_status: 'New',
            status,
            resume_attached: i % 5 !== 0,
            email_valid: status === 'ready' || status === 'duplicate',
            shortlisted: i % 3 !== 0,
            selected: status === 'ready' || status === 'duplicate',
        });
    }

    return rows;
}

export const MOCK_RECIPIENTS = createMockRecipients(250);

export function recipientFromNavigationPayload(
    payload: Array<{
        id: number;
        full_name: string;
        primary_email?: string | null;
        phone?: string | null;
        job_title?: string;
        company_name?: string;
        status?: string;
        resume?: string | null;
    }>,
): BulkEmailRecipient[] {
    const seen = new Set<string>();
    return payload.map((row) => {
        const email = row.primary_email?.trim() || null;
        const status = deriveStatus(email, seen);
        return {
            id: row.id,
            full_name: row.full_name?.trim() || `Candidate ${row.id}`,
            job_title: row.job_title?.trim() || 'Open Role',
            company_name: row.company_name?.trim() || 'Company',
            email,
            phone: row.phone?.trim() || null,
            candidate_status: row.status?.trim() || 'New',
            status,
            resume_attached: Boolean(row.resume),
            email_valid: status === 'ready' || status === 'duplicate',
            shortlisted: (row.status || '').toLowerCase() === 'shortlisted',
            selected: status === 'ready' || status === 'duplicate',
        };
    });
}
