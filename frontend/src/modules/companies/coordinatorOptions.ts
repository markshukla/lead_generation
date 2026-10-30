import type { CompanyMemberOption } from '@/modules/companies/services/companiesService';
import type { JobOwner } from '@/modules/jobs/services/jobsService';
import { sortCoordinatorsAlphabetically } from '@/modules/jobs/jobOwnerDisplay';

const EXTERNAL_CLIENT_ROLE = 'External Client';

/** TechBeam internal coordinator roles (excludes external client company users). */
const INTERNAL_COORDINATOR_ROLE_NAMES = new Set(['Admin', 'Recruiter', 'BDM']);

/**
 * Build deduplicated coordinator dropdown options from company members API rows.
 * Keeps internal Admin / Recruiter / BDM users; drops external client members.
 */
export function companyMembersToCoordinatorOptions(members: CompanyMemberOption[]): JobOwner[] {
    const seen = new Set<number>();
    const users: JobOwner[] = [];
    for (const row of members) {
        const user = row.user;
        if (!user?.id) continue;
        const roleName = (row.role_name ?? '').trim();
        if (roleName === EXTERNAL_CLIENT_ROLE) continue;
        if (roleName && !INTERNAL_COORDINATOR_ROLE_NAMES.has(roleName)) continue;
        if (seen.has(user.id)) continue;
        seen.add(user.id);
        users.push(user);
    }
    return sortCoordinatorsAlphabetically(users);
}
