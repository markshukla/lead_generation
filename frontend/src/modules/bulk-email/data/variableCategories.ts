export type VariableCategory = {
    id: string;
    label: string;
    variables: string[];
};

/** Frontend merge-tag labels — keep in sync with backend BULK_EMAIL_MERGE_TAG_ALLOWLIST. */
export const VARIABLE_CATEGORIES: VariableCategory[] = [
    {
        id: 'candidate',
        label: 'Candidate',
        variables: ['{{candidate_name}}', '{{candidate_email}}', '{{candidate_phone}}'],
    },
    {
        id: 'job',
        label: 'Job',
        variables: ['{{job_title}}', '{{job_location}}', '{{salary}}'],
    },
    {
        id: 'company',
        label: 'Company',
        variables: ['{{company_name}}', '{{company_website}}'],
    },
    {
        id: 'recruiter',
        label: 'Recruiter',
        variables: ['{{recruiter_name}}', '{{recruiter_email}}'],
    },
    {
        id: 'interview',
        label: 'Interview',
        variables: ['{{interview_date}}', '{{interview_time}}', '{{meeting_link}}'],
    },
    {
        id: 'offer',
        label: 'Offer',
        variables: ['{{joining_date}}', '{{offer_amount}}'],
    },
];

/** Tag names without braces — mirrors backend BULK_EMAIL_MERGE_TAG_ALLOWLIST. */
export const BULK_EMAIL_MERGE_TAG_NAMES = VARIABLE_CATEGORIES.flatMap((category) =>
    category.variables.map((token) => token.replace(/^\{\{|\}\}$/g, '')),
);
