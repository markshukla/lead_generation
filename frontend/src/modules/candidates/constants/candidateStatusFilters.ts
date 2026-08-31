export const STATUS_FILTERS = [
    'All Status',
    'New',
    'Contacted',
    'Screening',
    'Shortlisted',
    'Interview L1',
    'Interview L2',
    'Offer',
    'Hired',
    'Rejected',
    'Others',
] as const;

export const SELECTABLE_STATUS_FILTERS = STATUS_FILTERS.filter((status) => status !== 'All Status');
