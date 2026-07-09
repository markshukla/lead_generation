import type { AttachmentOption } from '@/modules/bulk-email/types';

export const MOCK_ATTACHMENTS: AttachmentOption[] = [
    { id: 'resume', label: 'Resume', sizeMb: 2.4 },
    { id: 'jd', label: 'Job Description', sizeMb: 1.1 },
    { id: 'brochure', label: 'Company Brochure', sizeMb: 4.8 },
    { id: 'interview', label: 'Interview Schedule', sizeMb: 0.3 },
    { id: 'offer', label: 'Offer Letter', sizeMb: 0.9 },
    { id: 'custom', label: 'Custom Attachment', sizeMb: 1.5 },
];
