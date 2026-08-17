import type { JobOwner } from '@/modules/jobs/services/jobsService';

export type RecipientStatus =
    | 'ready'
    | 'missing_email'
    | 'invalid_email'
    | 'missing_phone'
    | 'invalid_phone'
    | 'duplicate'
    | 'skipped';

export type RecipientFilter =
    | 'all'
    | 'ready'
    | 'missing_email'
    | 'missing_phone'
    | 'duplicate'
    | 'invalid_email'
    | 'invalid_phone'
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
    linkedin_url?: string | null;
    candidate_coordinator?: JobOwner | null;
    candidate_coordinator_id?: number | null;
    expected_joining?: string | null;
};

export type BulkEmailLaunchConfig = {
    recipients: BulkEmailRecipient[];
    jobContext?: BulkEmailJobContext | null;
    source: BulkEmailSource;
    sessionKey: string;
};

export type DuplicatePhoneMatch = {
    id: number;
    full_name: string;
    phone: string | null;
    email: string | null;
    linkedin_url?: string | null;
};

export type BulkEmailRecipient = {
    id: number;
    full_name: string;
    job_title: string;
    company_name: string;
    email: string | null;
    phone: string | null;
    linkedin_url?: string | null;
    candidate_status: string;
    status: RecipientStatus;
    resume_attached: boolean;
    email_valid: boolean;
    shortlisted: boolean;
    selected: boolean;
    duplicate_of?: DuplicatePhoneMatch | null;
    candidate_coordinator?: JobOwner | null;
    candidate_coordinator_id?: number | null;
    expected_joining?: string | null;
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

export type BulkEmailUploadConfig = {
    max_file_size_mb: number;
    max_total_size_mb: number;
    max_file_size_bytes: number;
    max_total_size_bytes: number;
    allowed_extensions: string[];
};

export type BulkEmailCoordinatorOption = {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
    recruiter_name: string;
    recruiter_email: string;
    label: string;
};

export type CustomBulkEmailAttachment = {
    id?: number;
    localKey: string;
    filename: string;
    sizeBytes: number;
    contentType: string;
    uploadedAt?: string | null;
    uploadProgress?: number | null;
    errorMessage?: string | null;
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
    customAttachmentCount: number;
    customSizeMb: number;
    totalAttachmentSizeMb: number;
    maxTotalAttachmentSizeMb: number;
    willSend: number;
};
