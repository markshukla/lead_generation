'use client';

import { Loader2, PenLine, Reply, SendHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

const fieldClass =
    'w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-[13px] leading-normal text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-0';

type EmailComposerProps = {
    composerOpen: 'reply' | 'new' | null;
    composeMode: 'reply' | 'new';
    composerText: string;
    newSubject: string;
    isSending: boolean;
    onOpen: (mode: 'reply' | 'new') => void;
    onClose: () => void;
    onComposerTextChange: (value: string) => void;
    onSubjectChange: (value: string) => void;
    onSend: () => void;
    /** When true, always show subject field (empty-state new email). */
    showSubjectWhenNew?: boolean;
    /** Empty thread list: only new-message entry, no reply shortcuts. */
    variant?: 'thread' | 'empty';
};

export function EmailComposer({
    composerOpen,
    composeMode,
    composerText,
    newSubject,
    isSending,
    onOpen,
    onClose,
    onComposerTextChange,
    onSubjectChange,
    onSend,
    showSubjectWhenNew = true,
    variant = 'thread',
}: EmailComposerProps) {
    if (composerOpen === null) {
        if (variant === 'empty') {
            return (
                <button
                    type="button"
                    onClick={() => onOpen('new')}
                    className="inline-flex items-center gap-1.5 text-[13px] text-gray-600 transition hover:text-gray-900"
                >
                    <PenLine className="h-3.5 w-3.5 shrink-0" />
                    New message
                </button>
            );
        }

        return (
            <div className="flex w-full flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-4 px-0.5">
                    <button
                        type="button"
                        onClick={() => onOpen('reply')}
                        className="inline-flex items-center gap-1.5 text-[13px] text-gray-600 transition hover:text-gray-900"
                    >
                        <Reply className="h-3.5 w-3.5 shrink-0" />
                        Reply
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpen('new')}
                        className="inline-flex items-center gap-1.5 text-[13px] text-gray-600 transition hover:text-gray-900"
                    >
                        <PenLine className="h-3.5 w-3.5 shrink-0" />
                        New message
                    </button>
                </div>
            </div>
        );
    }

    const showSubject =
        composerOpen === 'new' && (showSubjectWhenNew || composeMode === 'new');

    return (
        <div
            className="flex max-h-[min(240px,42dvh)] w-full min-w-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm"
            role="form"
            aria-label={composerOpen === 'new' ? 'Compose new email' : 'Reply to email'}
        >
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-y-contain p-4 [overflow-scrolling:touch]">
                {showSubject ? (
                    <div className="flex shrink-0 flex-col gap-1.5">
                        <label
                            htmlFor="email-composer-subject"
                            className="text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                        >
                            Subject
                        </label>
                        <input
                            id="email-composer-subject"
                            value={newSubject}
                            onChange={(e) => onSubjectChange(e.target.value)}
                            placeholder="Subject"
                            className={fieldClass}
                        />
                    </div>
                ) : null}

                <div className="flex min-h-0 flex-col gap-1.5">
                    <label
                        htmlFor="email-composer-body"
                        className="text-[11px] font-semibold uppercase tracking-wide text-gray-500"
                    >
                        Message
                    </label>
                    <textarea
                        id="email-composer-body"
                        value={composerText}
                        onChange={(e) => onComposerTextChange(e.target.value)}
                        rows={3}
                        autoFocus
                        placeholder="Type a message…"
                        className={cn(fieldClass, 'min-h-[72px] resize-y')}
                    />
                </div>
            </div>

            <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-3 border-t border-gray-100 bg-gray-50/80 px-4 py-3">
                <button
                    type="button"
                    disabled={!composerText.trim() || isSending}
                    onClick={onSend}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-4 py-2 text-[12px] font-semibold text-white shadow-sm transition hover:bg-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-50"
                >
                    {isSending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                        <SendHorizontal className="h-4 w-4" />
                    )}
                    Send
                </button>
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg px-3 py-2 text-[12px] font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
                >
                    Discard
                </button>
            </div>
        </div>
    );
}
