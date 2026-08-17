'use client';

import type { DuplicatePhoneMatch } from '@/modules/bulk-email/types';

type Props = {
    match: DuplicatePhoneMatch;
    phone: string | null;
};

export function DuplicatePhoneTooltipContent({ match, phone }: Props) {
    return (
        <div className="space-y-2">
            <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                    Duplicate phone number
                </p>
                <p className="mt-1 text-[13px] font-semibold text-gray-900">
                    Duplicate with {match.full_name}
                </p>
                {phone ? (
                    <p className="mt-0.5 font-mono text-[12px] text-gray-700">{phone}</p>
                ) : null}
            </div>
            <div className="space-y-1 border-t border-gray-100 pt-2 text-[12px] text-gray-600">
                <p>This number is already used by:</p>
                <p>
                    <span className="font-medium text-gray-700">Candidate Name:</span>{' '}
                    {match.full_name}
                </p>
                {match.phone ? (
                    <p>
                        <span className="font-medium text-gray-700">Phone:</span> {match.phone}
                    </p>
                ) : null}
                {match.email ? (
                    <p>
                        <span className="font-medium text-gray-700">Email:</span> {match.email}
                    </p>
                ) : null}
                {match.linkedin_url ? (
                    <p className="break-all">
                        <span className="font-medium text-gray-700">LinkedIn:</span>{' '}
                        {match.linkedin_url}
                    </p>
                ) : null}
            </div>
        </div>
    );
}
