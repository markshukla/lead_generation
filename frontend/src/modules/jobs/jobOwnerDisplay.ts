import type { Job, JobOwner } from '@/modules/jobs/services/jobsService';

export const JOB_OWNER_UNASSIGNED_LABEL = 'Unassigned';

export type JobOwnerDisplay = {
    isUnassigned: boolean;
    /** Trimmed first + last name, or null when empty. */
    name: string | null;
    /** Name for UI when empty — shows em dash, not email. */
    nameLabel: string;
    email: string | null;
    /** Table / compact single-line label (name, else email, else Unassigned). */
    compactLabel: string;
};

export function getJobOwnerDisplay(owner?: JobOwner | null): JobOwnerDisplay {
    if (!owner) {
        return {
            isUnassigned: true,
            name: null,
            nameLabel: JOB_OWNER_UNASSIGNED_LABEL,
            email: null,
            compactLabel: JOB_OWNER_UNASSIGNED_LABEL,
        };
    }

    const name = `${owner.first_name ?? ''} ${owner.last_name ?? ''}`.trim() || null;
    const email = owner.email?.trim() || null;

    return {
        isUnassigned: false,
        name,
        nameLabel: name ?? '—',
        email,
        compactLabel: name || email || JOB_OWNER_UNASSIGNED_LABEL,
    };
}

export function getJobOwnerDisplayFromJob(job: Pick<Job, 'owner'>): JobOwnerDisplay {
    return getJobOwnerDisplay(job.owner);
}

export function formatOwnerOptionLabel(owner: JobOwner): string {
    const { name, email } = getJobOwnerDisplay(owner);
    if (name && email) return `${name} (${email})`;
    return name || email || `User #${owner.id}`;
}

export function sortCoordinatorsAlphabetically(coordinators: JobOwner[]): JobOwner[] {
    return [...coordinators].sort((a, b) =>
        formatOwnerOptionLabel(a).localeCompare(formatOwnerOptionLabel(b), undefined, {
            sensitivity: 'base',
        }),
    );
}
