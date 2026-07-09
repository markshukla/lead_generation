'use client';

import { Paperclip } from 'lucide-react';
import type { AttachmentOption } from '@/modules/bulk-email/types';
import { labelClass } from '@/modules/bulk-email/components/shared';

type Props = {
    attachments: AttachmentOption[];
    checked: Set<string>;
    onToggle: (id: string) => void;
};

export function AttachmentPanel({ attachments, checked, onToggle }: Props) {
    return (
        <div>
            <p className={`${labelClass} flex items-center gap-1.5`}>
                <Paperclip className="h-3.5 w-3.5" />
                Attachments
            </p>
            <div className="flex flex-wrap gap-2">
                {attachments.map((attachment) => {
                    const isChecked = checked.has(attachment.id);
                    return (
                        <label
                            key={attachment.id}
                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:shadow-sm ${
                                isChecked
                                    ? 'border-purple-200 bg-purple-50 text-purple-800'
                                    : 'border-gray-200 bg-white text-gray-600 hover:border-purple-200'
                            }`}
                        >
                            <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => onToggle(attachment.id)}
                                className="h-3.5 w-3.5 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                            />
                            {attachment.label}
                            <span className="text-[10px] text-gray-400">{attachment.sizeMb} MB</span>
                        </label>
                    );
                })}
            </div>
        </div>
    );
}
