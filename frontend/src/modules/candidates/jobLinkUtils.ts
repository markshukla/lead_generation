import type { JobLinkLeadOption } from '@/modules/candidates/bulk/BulkJobLinkSelectors';
import { formatJobTitle } from '@/modules/candidates/bulk/BulkJobLinkSelectors';
import type { Job } from '@/modules/jobs/services/jobsService';

/** Open, non-archived postings shown in link selectors. */
export function filterLinkableJobs(jobs: Job[]): Job[] {
    return jobs.filter((job) => !job.is_archived && (job.status ?? 'open') === 'open');
}

function leadIdOf(job: Job): number | null {
    const raw = job.lead_id ?? job.lead?.id;
    if (raw === undefined || raw === null) return null;
    const id = Number(raw);
    return Number.isNaN(id) ? null : id;
}

/** Companies derived from visible open job postings (not all CRM leads). */
export function buildLeadOptionsFromJobs(jobs: Job[]): JobLinkLeadOption[] {
    const linkable = filterLinkableJobs(jobs);
    const metaByLead = new Map<number, { company: string; email?: string }>();
    for (const job of linkable) {
        const id = leadIdOf(job);
        if (id === null || metaByLead.has(id)) continue;
        metaByLead.set(id, {
            company: job.lead?.company_name?.trim() || `Client #${id}`,
            email: job.lead?.email?.trim() || undefined,
        });
    }

    const nameCounts = new Map<string, number>();
    for (const { company } of metaByLead.values()) {
        const key = company.toLowerCase();
        nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }

    return [...metaByLead.entries()]
        .map(([id, meta]) => {
            const duplicateName = (nameCounts.get(meta.company.toLowerCase()) ?? 0) > 1;
            let label = meta.company;
            if (duplicateName) {
                label = meta.email ? `${meta.company} · ${meta.email}` : `${meta.company} (#${id})`;
            }
            return { id, label };
        })
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

export function jobsForLeadId(jobs: Job[], leadId: number | ''): Job[] {
    if (leadId === '') return [];
    return filterLinkableJobs(jobs).filter((job) => leadIdOf(job) === leadId);
}

export function formatJobOptionLabel(job: Job): string {
    const title = formatJobTitle(job);
    const bits = [title];
    const location = job.job_location?.trim();
    if (location) bits.push(location);
    const clientJobId = job.client_job_id;
    if (clientJobId != null && String(clientJobId).trim() !== '') {
        bits.push(`ID ${clientJobId}`);
    } else {
        bits.push(`#${job.id}`);
    }
    return bits.join(' · ');
}

export function mergeJobsByLead(existing: Job[], incoming: Job[]): Job[] {
    const map = new Map<number, Job>();
    for (const job of [...existing, ...incoming]) {
        map.set(job.id, job);
    }
    return [...map.values()];
}
