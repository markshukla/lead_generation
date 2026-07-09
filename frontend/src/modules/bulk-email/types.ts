export type RecipientStatus =
    | 'ready'
    | 'missing_email'
    | 'invalid_email'
    | 'duplicate'
    | 'skipped';

export type RecipientFilter =
    | 'all'
    | 'ready'
    | 'missing_email'
    | 'duplicate'
    | 'invalid_email'
    | 'skipped'
    | 'selected';

export type BulkEmailSource = 'candidates' | 'shortlisted' | 'standalone';

export type BulkEmailJobContext = {
    jobId?: number;
    jobTitle: string;
    companyName: string;
    clientName: string;
    jobLocation?: string;
};

export type BulkEmailRecipientInput = {
    id: number;
    full_name: string;
    primary_email?: string | null;
    phone?: string | null;
    job_title?: string;
    company_name?: string;
    candidate_status?: string;
    resume?: string | null;
    shortlisted?: boolean;
};

export type BulkEmailLaunchConfig = {
    recipients: BulkEmailRecipient[];
    jobContext?: BulkEmailJobContext | null;
    source: BulkEmailSource;
    sessionKey: string;
};

export type BulkEmailRecipient = {
    id: number;
    full_name: string;
    job_title: string;
    company_name: string;
    email: string | null;
    phone: string | null;
    candidate_status: string;
    status: RecipientStatus;
    resume_attached: boolean;
    email_valid: boolean;
    shortlisted: boolean;
    selected: boolean;
};

export type EmailTemplate = {
    id: string;
    label: string;
    description: string;
    subject: string;
    body: string;
    createdBy: string;
    lastUpdated: string;
    variablesUsed: string[];
};

export type AttachmentOption = {
    id: string;
    label: string;
    sizeMb: number;
};

export type MergeContext = {
    candidate_name: string;
    candidate_email: string;
    candidate_phone: string;
    job_title: string;
    job_location: string;
    salary: string;
    company_name: string;
    company_website: string;
    recruiter_name: string;
    recruiter_email: string;
    interview_date: string;
    interview_time: string;
    meeting_link: string;
    joining_date: string;
    offer_amount: string;
};

export type CampaignStats = {
    selected: number;
    ready: number;
    skipped: number;
    missingEmail: number;
    duplicate: number;
    invalidEmail: number;
    attachments: number;
    estimatedSizeMb: number;
    willSend: number;
};
