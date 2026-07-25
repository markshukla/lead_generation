export const ADD_CANDIDATE_SOURCE_OPTIONS = [
    { value: 'manual', label: 'Manual Entry' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'email', label: 'Email' },
    { value: 'referral', label: 'Referral' },
    { value: 'job_portal', label: 'Job Portal' },
    { value: 'website', label: 'Company Website' },
    { value: 'other', label: 'Other' },
] as const;

export const ADD_CANDIDATE_DOC_ACCEPT =
    '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
