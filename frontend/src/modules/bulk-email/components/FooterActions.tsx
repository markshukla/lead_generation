'use client';

import { Calendar, Paperclip, Save, Send } from 'lucide-react';
import type { CampaignStats } from '@/modules/bulk-email/types';

type Props = {
    stats: CampaignStats;
    onSaveDraft: () => void;
    onSchedule: () => void;
    onSendEmails: () => void;
};

export function FooterActions({ stats, onSaveDraft, onSchedule, onSendEmails }: Props) {
    return (
        <footer className="shrink-0 border-t border-gray-200 bg-white/95 px-6 py-3 shadow-[0_-4px_24px_rgba(0,0,0,0.06)] backdrop-blur-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-gray-600">
                    <span>
                        Selected: <strong className="text-gray-900">{stats.selected}</strong>
                    </span>
                    <span>
                        Ready: <strong className="text-emerald-700">{stats.ready}</strong>
                    </span>
                    <span>
                        Skipped: <strong className="text-gray-700">{stats.skipped}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <Paperclip className="h-3.5 w-3.5 text-gray-400" />
                        Attachments: <strong className="text-gray-900">{stats.attachments}</strong>
                        <span className="text-gray-400">({stats.estimatedSizeMb} MB)</span>
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onSaveDraft}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-50"
                    >
                        <Save className="h-3.5 w-3.5" />
                        Save Draft
                    </button>
                    <button
                        type="button"
                        onClick={onSchedule}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-3 py-2 text-xs font-semibold text-purple-700 transition hover:bg-purple-50"
                    >
                        <Calendar className="h-3.5 w-3.5" />
                        Schedule
                    </button>
                    <button
                        type="button"
                        onClick={onSendEmails}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-purple-700"
                    >
                        <Send className="h-3.5 w-3.5" />
                        Send Emails
                    </button>
                </div>
            </div>
        </footer>
    );
}
