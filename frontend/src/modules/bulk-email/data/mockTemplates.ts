import type { EmailTemplate } from '@/modules/bulk-email/types';

export const MOCK_EMAIL_TEMPLATES: EmailTemplate[] = [
    {
        id: 'blank',
        label: 'Blank',
        description: 'Start from an empty email.',
        subject: '',
        body: '',
        createdBy: 'System',
        lastUpdated: '—',
        variablesUsed: [],
    },
    {
        id: 'shortlist',
        label: 'Shortlist',
        description: 'Notify shortlisted candidates about next steps.',
        subject: 'Next steps for {{job_title}} at {{company_name}}',
        body: `<p>Hi {{candidate_name}},</p>
<p>Thank you for your interest in the <strong>{{job_title}}</strong> role at <strong>{{company_name}}</strong>. We were impressed with your profile and would like to move forward.</p>
<p>Please reply with your availability for a brief discussion this week.</p>
<p>Best regards,<br/>{{recruiter_name}}</p>`,
        createdBy: 'Anita Sharma',
        lastUpdated: 'Mar 12, 2026',
        variablesUsed: ['{{candidate_name}}', '{{job_title}}', '{{company_name}}', '{{recruiter_name}}'],
    },
    {
        id: 'interview',
        label: 'Interview Invitation',
        description: 'Invite candidates to schedule an interview.',
        subject: 'Interview invitation — {{job_title}}',
        body: `<p>Hi {{candidate_name}},</p>
<p>Congratulations! We would like to invite you for an interview for the <strong>{{job_title}}</strong> position.</p>
<p>Proposed slot: {{interview_date}} at {{interview_time}}.<br/>Meeting link: {{meeting_link}}</p>
<p>Best regards,<br/>{{recruiter_name}}</p>`,
        createdBy: 'Anita Sharma',
        lastUpdated: 'Mar 8, 2026',
        variablesUsed: ['{{candidate_name}}', '{{job_title}}', '{{interview_date}}', '{{interview_time}}', '{{meeting_link}}'],
    },
    {
        id: 'follow-up',
        label: 'Follow-up',
        description: 'Follow up with candidates who have not responded.',
        subject: 'Following up — {{job_title}} at {{company_name}}',
        body: `<p>Hi {{candidate_name}},</p>
<p>I wanted to follow up regarding the {{job_title}} opportunity at {{company_name}}. Please let us know if you are still interested.</p>
<p>Best regards,<br/>{{recruiter_name}}</p>`,
        createdBy: 'Recruiting Team',
        lastUpdated: 'Feb 28, 2026',
        variablesUsed: ['{{candidate_name}}', '{{job_title}}', '{{company_name}}', '{{recruiter_name}}'],
    },
    {
        id: 'offer',
        label: 'Offer Letter',
        description: 'Share offer details with selected candidates.',
        subject: 'Offer for {{job_title}} — {{company_name}}',
        body: `<p>Hi {{candidate_name}},</p>
<p>We are pleased to extend an offer for the {{job_title}} role at {{company_name}}.</p>
<p>Expected joining: {{joining_date}}<br/>Offer amount: {{offer_amount}}</p>
<p>Best regards,<br/>{{recruiter_name}}</p>`,
        createdBy: 'HR Team',
        lastUpdated: 'Feb 15, 2026',
        variablesUsed: ['{{candidate_name}}', '{{job_title}}', '{{company_name}}', '{{joining_date}}', '{{offer_amount}}'],
    },
];

export const MOCK_FROM_ACCOUNTS = [
    { id: 'admin', label: 'admin@gmail.com' },
    { id: 'recruiter', label: 'recruiter@company.com' },
];
