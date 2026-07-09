'use client';

import type { BulkEmailJobContext, BulkEmailRecipient } from '@/modules/bulk-email/types';
import { PreviewHeader } from '@/modules/bulk-email/components/PreviewHeader';
import { applyMergeTags, defaultMergeContext } from '@/modules/bulk-email/utils/campaignUtils';
import { panelClass, panelHeaderClass } from '@/modules/bulk-email/components/shared';

type Props = {
    subject: string;
    bodyHtml: string;
    fromLabel: string;
    recipient: BulkEmailRecipient | null;
    jobContext?: BulkEmailJobContext | null;
    attachmentLabels: string[];
};

const SIGNATURE = `<p style="margin-top:16px;color:#6b7280;font-size:13px;">Best regards,<br/><strong>Anita Sharma</strong><br/>Senior Recruiter · Talent Acquisition<br/>+91 98765 43210</p>`;

const FALLBACK_RECIPIENT: BulkEmailRecipient = {
    id: 0,
    full_name: 'Candidate Name',
    job_title: 'Job Title',
    company_name: 'Company',
    email: 'candidate@example.com',
    phone: null,
    candidate_status: 'New',
    status: 'ready',
    resume_attached: true,
    email_valid: true,
    shortlisted: true,
    selected: true,
};

export function EmailPreview({
    subject,
    bodyHtml,
    fromLabel,
    recipient,
    jobContext,
    attachmentLabels,
}: Props) {
    const activeRecipient = recipient ?? FALLBACK_RECIPIENT;
    const context = defaultMergeContext(activeRecipient, jobContext);
    const mergedSubject = applyMergeTags(subject, context);
    const mergedBody = applyMergeTags(bodyHtml || '<p class="text-gray-400">Start composing your email…</p>', context);
    const toLabel = activeRecipient.email || activeRecipient.full_name;

    return (
        <section className={panelClass}>
            <div className={panelHeaderClass}>Preview</div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
                <div className="mx-auto flex h-full min-h-0 w-full max-w-full flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-md">
                    <PreviewHeader
                        fromLabel={fromLabel}
                        toLabel={toLabel}
                        subject={mergedSubject}
                        companyName={activeRecipient.company_name}
                    />
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-sm leading-relaxed text-gray-800">
                        <div
                            className="prose prose-sm max-w-none [&_p]:mb-3"
                            dangerouslySetInnerHTML={{ __html: mergedBody }}
                        />
                        <div dangerouslySetInnerHTML={{ __html: SIGNATURE }} />
                    </div>
                    {attachmentLabels.length > 0 ? (
                        <div className="shrink-0 border-t border-gray-100 px-4 py-3">
                            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                                Attachments
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {attachmentLabels.map((label) => (
                                    <span
                                        key={label}
                                        className="rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[11px] text-gray-600"
                                    >
                                        {label}
                                    </span>
                                ))}
                            </div>
                        </div>
                    ) : null}
                    <div className="shrink-0 border-t border-gray-100 bg-gray-50 px-4 py-2 text-center text-[10px] text-gray-400">
                        Sent via CRM Bulk Email · Preview only
                    </div>
                </div>
            </div>
        </section>
    );
}
