'use client';

import { useMemo } from 'react';
import {
    splitJobReferLinkInput,
    validateJobReferLinksList,
} from '@/modules/jobs/validation/jobReferLinkValidation';

type Props = {
    value: string[];
    onChange: (next: string[]) => void;
    disabled?: boolean;
    error?: string | null;
    label?: string;
    helpText?: string;
};

export function JobReferLinksEditor({
    value,
    onChange,
    disabled = false,
    error = null,
    label = 'Job Refer Links',
    helpText = 'One URL per line or comma-separated (LinkedIn, company careers page, etc.).',
}: Props) {
    const textValue = useMemo(() => (value ?? []).join('\n'), [value]);

    const handleBlur = (text: string) => {
        try {
            onChange(validateJobReferLinksList(splitJobReferLinkInput(text)));
        } catch {
            // Keep raw parsed tokens; save/submit validation surfaces errors.
            onChange(splitJobReferLinkInput(text));
        }
    };

    return (
        <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">{label}</label>
            <textarea
                value={textValue}
                disabled={disabled}
                onChange={(e) => onChange(splitJobReferLinkInput(e.target.value))}
                onBlur={(e) => handleBlur(e.target.value)}
                placeholder={'https://linkedin.com/jobs/view/123\nhttps://company.com/careers/senior-engineer'}
                rows={4}
                className="min-h-[96px] w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500 disabled:cursor-not-allowed disabled:bg-gray-50"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'job-refer-links-error' : undefined}
            />
            {helpText ? <p className="mt-1 text-[11px] text-gray-500">{helpText}</p> : null}
            {error ? (
                <p id="job-refer-links-error" className="mt-1 text-xs text-red-500">
                    {error}
                </p>
            ) : null}
        </div>
    );
}

export {
    splitJobReferLinkInput,
    validateJobReferLinksList,
    validateJobReferLinks,
} from '@/modules/jobs/validation/jobReferLinkValidation';
