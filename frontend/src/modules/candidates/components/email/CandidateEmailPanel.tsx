'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Mail } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmailComposer } from '@/modules/candidates/components/email/EmailComposer';
import {
    EMAIL_DIRECTION,
    listCandidateEmailThreads,
    listThreadMessages,
    replyToThread,
    sendCandidateEmail,
    type CandidateEmailLog,
} from '@/modules/candidates/services/candidateEmailService';

function formatSentShort(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
        return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatSentFull(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function messageFromTo(msg: CandidateEmailLog): { from: string; to: string } {
    const company = msg.company_sender_display || msg.company_mailbox || msg.sender;
    const counterparty = msg.counterparty_display || msg.recipient || msg.sender;
    if (msg.direction === EMAIL_DIRECTION.OUTBOUND) {
        return { from: company, to: counterparty };
    }
    return { from: counterparty, to: company };
}

export type CandidateEmailPanelBackState = {
    canBack: boolean;
    back: () => void;
};

export function CandidateEmailPanel({
    candidateId,
    fullPage = false,
    onBackStateChange,
}: {
    candidateId: number;
    fullPage?: boolean;
    /** Lets parent footer show Back and navigate within email (composer / thread list). */
    onBackStateChange?: (state: CandidateEmailPanelBackState) => void;
}) {
    const queryClient = useQueryClient();
    const [selectedThreadId, setSelectedThreadId] = useState<number | null>(null);
    const [folderFilter, setFolderFilter] = useState<'all' | 'unread' | 'sent'>('all');
    const [composerText, setComposerText] = useState('');
    const [newSubject, setNewSubject] = useState('');
    const [composeMode, setComposeMode] = useState<'reply' | 'new'>('reply');
    const [composerOpen, setComposerOpen] = useState<'reply' | 'new' | null>(null);

    const closeComposer = () => {
        setComposerOpen(null);
        setComposerText('');
        setNewSubject('');
    };

    const openComposer = (mode: 'reply' | 'new') => {
        setComposeMode(mode);
        setComposerOpen(mode);
    };

    const unreadOnly = folderFilter === 'unread';

    const threadsQuery = useInfiniteQuery({
        queryKey: ['candidate-email-threads', candidateId, folderFilter],
        queryFn: ({ pageParam, signal }) =>
            listCandidateEmailThreads(candidateId, {
                signal,
                cursor: pageParam as string | undefined,
                unreadOnly,
            }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 30_000,
    });

    const allThreads = useMemo(
        () => threadsQuery.data?.pages.flatMap((p) => p.items) ?? [],
        [threadsQuery.data],
    );

    const threads = useMemo(() => {
        if (folderFilter !== 'sent') return allThreads;
        return allThreads.filter((t) => t.last_direction === EMAIL_DIRECTION.OUTBOUND);
    }, [allThreads, folderFilter]);

    const activeThread =
        selectedThreadId != null
            ? threads.find((t) => t.id === selectedThreadId) ?? null
            : fullPage
              ? threads[0] ?? null
              : null;

    const messagesQuery = useInfiniteQuery({
        queryKey: ['thread-messages', activeThread?.id],
        queryFn: ({ pageParam, signal }) =>
            listThreadMessages(activeThread!.id, {
                signal,
                cursor: pageParam as string | undefined,
            }),
        enabled: !!activeThread?.id,
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 15_000,
    });

    const messages = useMemo(() => {
        const flat = messagesQuery.data?.pages.flatMap((p) => p.items) ?? [];
        return [...flat].sort(
            (a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime(),
        );
    }, [messagesQuery.data]);

    const sendMutation = useMutation({
        mutationFn: async () => {
            if (composeMode === 'new' || !activeThread) {
                return sendCandidateEmail(candidateId, {
                    subject: newSubject || 'Message',
                    body_text: composerText,
                });
            }
            return replyToThread(activeThread.id, { body_text: composerText });
        },
        onSuccess: () => {
            closeComposer();
            queryClient.invalidateQueries({ queryKey: ['candidate-email-threads', candidateId] });
            if (activeThread) {
                queryClient.invalidateQueries({ queryKey: ['thread-messages', activeThread.id] });
            }
        },
    });

    useEffect(() => {
        if (fullPage && !selectedThreadId && threads[0]) {
            setSelectedThreadId(threads[0].id);
        }
    }, [fullPage, threads, selectedThreadId]);

    useEffect(() => {
        if (selectedThreadId && !threads.some((t) => t.id === selectedThreadId)) {
            setSelectedThreadId(threads[0]?.id ?? null);
        }
    }, [threads, selectedThreadId]);

    useEffect(() => {
        setComposerOpen(null);
        setComposerText('');
        setNewSubject('');
    }, [activeThread?.id]);

    const showThreadDetail = !fullPage && activeThread !== null;

    const handleEmailBack = useCallback(() => {
        if (composerOpen !== null) {
            closeComposer();
            return;
        }
        if (!fullPage && selectedThreadId !== null) {
            setSelectedThreadId(null);
        }
    }, [composerOpen, fullPage, selectedThreadId]);

    const canEmailBack =
        composerOpen !== null || (!fullPage && selectedThreadId !== null);

    useEffect(() => {
        onBackStateChange?.({ canBack: canEmailBack, back: handleEmailBack });
    }, [canEmailBack, handleEmailBack, onBackStateChange]);

    const composerBlock = (
        <EmailComposer
            composerOpen={composerOpen}
            composeMode={composeMode}
            composerText={composerText}
            newSubject={newSubject}
            isSending={sendMutation.isPending}
            onOpen={openComposer}
            onClose={closeComposer}
            onComposerTextChange={setComposerText}
            onSubjectChange={setNewSubject}
            onSend={() => sendMutation.mutate()}
        />
    );

    const threadList = (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-gray-100 px-4 py-2">
                <button
                    type="button"
                    onClick={() => setFolderFilter('all')}
                    className={cn(
                        'rounded-md px-2.5 py-1 text-[12px] font-semibold',
                        folderFilter === 'all' ? 'bg-purple-100 text-[#7C3AED]' : 'text-gray-500',
                    )}
                >
                    All
                </button>
                <button
                    type="button"
                    onClick={() => setFolderFilter('unread')}
                    className={cn(
                        'rounded-md px-2.5 py-1 text-[12px] font-semibold',
                        folderFilter === 'unread' ? 'bg-purple-100 text-[#7C3AED]' : 'text-gray-500',
                    )}
                >
                    Unread
                </button>
                <button
                    type="button"
                    onClick={() => setFolderFilter('sent')}
                    className={cn(
                        'rounded-md px-2.5 py-1 text-[12px] font-semibold',
                        folderFilter === 'sent' ? 'bg-purple-100 text-[#7C3AED]' : 'text-gray-500',
                    )}
                >
                    Sent
                </button>
                <span className="text-[12px] text-gray-400">{threads.length} threads</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto scroll-smooth overscroll-y-contain [overflow-scrolling:touch]">
                {threads.length === 0 ? (
                    <p className="px-4 py-6 text-center text-[12px] text-gray-500">
                        {folderFilter === 'sent'
                            ? 'No sent conversations yet.'
                            : folderFilter === 'unread'
                              ? 'No unread conversations.'
                              : 'No conversations.'}
                    </p>
                ) : null}
                {threads.map((thread) => {
                    const active = activeThread?.id === thread.id;
                    return (
                        <button
                            key={thread.id}
                            type="button"
                            onClick={() => setSelectedThreadId(thread.id)}
                            className={cn(
                                'flex w-full flex-col gap-0.5 border-b border-gray-100 px-4 py-3 text-left',
                                active ? 'bg-purple-50/60' : 'hover:bg-gray-50',
                            )}
                        >
                            <div className="flex items-center gap-2">
                                {thread.unread_count > 0 ? (
                                    <span className="h-2 w-2 shrink-0 rounded-full bg-[#7C3AED]" />
                                ) : null}
                                <p className="truncate text-[12px] font-bold text-gray-900">
                                    {thread.subject || '(No subject)'}
                                </p>
                            </div>
                            <p className="line-clamp-2 text-[11px] text-gray-500">{thread.preview}</p>
                            <p className="text-[10px] text-gray-400">
                                {formatSentShort(thread.last_message_at)}
                            </p>
                        </button>
                    );
                })}
            </div>
        </div>
    );

    const timeline = (
        <div className="grid h-full min-h-0 w-full grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-white">
            {activeThread ? (
                <>
                    <header className="border-b border-gray-100 bg-white px-4 py-3">
                        <h2 className="line-clamp-2 text-[15px] font-bold leading-snug text-gray-900">
                            {activeThread.subject || '(No subject)'}
                        </h2>
                        <p className="mt-0.5 text-[11px] text-gray-400">
                            {activeThread.message_count} messages
                        </p>
                    </header>

                    <section
                        aria-label="Conversation messages"
                        className="min-h-0 overflow-y-auto scroll-smooth overscroll-y-contain px-4 py-4 [overflow-scrolling:touch]"
                    >
                        {messagesQuery.isLoading ? (
                            <div className="flex items-center justify-center gap-2 py-12 text-gray-500">
                                <Loader2 className="h-5 w-5 animate-spin text-[#7C3AED]" />
                                <span className="text-[13px]">Loading messages…</span>
                            </div>
                        ) : messages.length === 0 ? (
                            <p className="py-8 text-center text-[13px] text-gray-500">No messages in this thread.</p>
                        ) : (
                            <div className="flex flex-col gap-4">
                                {messages.map((msg) => {
                                    const headers = messageFromTo(msg);
                                    const outbound = msg.direction === EMAIL_DIRECTION.OUTBOUND;
                                    return (
                                        <article
                                            key={msg.id}
                                            className={cn(
                                                'rounded-lg border px-3 py-2.5 text-[13px]',
                                                outbound
                                                    ? 'ml-4 border-gray-100 bg-gray-50/60 sm:ml-8'
                                                    : 'mr-4 border-gray-100 bg-white sm:mr-8',
                                            )}
                                        >
                                            <p className="text-[11px] text-gray-500">
                                                <span className="font-semibold text-gray-700">From</span>{' '}
                                                {headers.from}
                                            </p>
                                            <p className="text-[11px] text-gray-500">
                                                <span className="font-semibold text-gray-700">To</span>{' '}
                                                {headers.to}
                                            </p>
                                            <p className="mt-1 text-[10px] text-gray-400">
                                                {formatSentFull(msg.sent_at)}
                                            </p>
                                            <div className="mt-2 space-y-2 break-words leading-relaxed text-gray-700">
                                                {msg.body_paragraphs?.length
                                                    ? msg.body_paragraphs.map((p, i) => (
                                                          <p key={i}>{p}</p>
                                                      ))
                                                    : (
                                                        <p>{msg.body_text || '(No body)'}</p>
                                                      )}
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </section>

                    <footer className="min-h-0 border-t border-gray-100 bg-white p-3">
                        {composerBlock}
                    </footer>
                </>
            ) : (
                <div className="row-span-3 flex items-center justify-center px-4 py-12 text-[13px] text-gray-500">
                    Select a conversation
                </div>
            )}
        </div>
    );

    if (threadsQuery.isLoading) {
        return (
            <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center gap-2 overflow-hidden text-gray-500">
                <Loader2 className="h-6 w-6 animate-spin text-[#7C3AED]" />
                <span className="text-[13px]">Loading conversations…</span>
            </div>
        );
    }

    if (threadsQuery.isError) {
        return (
            <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden px-6 text-center text-[13px] text-gray-600">
                Could not load conversations. Sync Outlook and run backfill if this is a new setup.
            </div>
        );
    }

    if (threads.length === 0) {
        return (
            <div className="grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
                <div className="min-h-0 overflow-y-auto overscroll-y-contain">
                    <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
                        <Mail className="h-8 w-8 text-gray-300" />
                        <p className="text-[13px] leading-relaxed text-gray-600">
                            No email threads yet. Sync inbox and sent folders, then run{' '}
                            <code className="text-[12px]">backfill_conversation_threads</code>.
                        </p>
                    </div>
                </div>
                <footer className="shrink-0 border-t border-gray-100 bg-white p-3">
                    <EmailComposer
                        variant="empty"
                        composerOpen={composerOpen}
                        composeMode={composeMode}
                        composerText={composerText}
                        newSubject={newSubject}
                        isSending={sendMutation.isPending}
                        onOpen={openComposer}
                        onClose={closeComposer}
                        onComposerTextChange={setComposerText}
                        onSubjectChange={setNewSubject}
                        onSend={() => sendMutation.mutate()}
                    />
                </footer>
            </div>
        );
    }

    if (fullPage) {
        return (
            <div className="flex h-full min-h-0 min-w-0 flex-1 divide-x divide-gray-100 overflow-hidden bg-white">
                <div className="flex h-full min-h-0 w-[min(100%,300px)] min-w-[220px] max-w-[320px] shrink-0 flex-col overflow-hidden">
                    {threadList}
                </div>
                <div className="h-full min-h-0 min-w-0 flex-1 overflow-hidden">{timeline}</div>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
            {showThreadDetail ? (
                <div className="h-full min-h-0 w-full overflow-hidden">{timeline}</div>
            ) : (
                threadList
            )}
        </div>
    );
}
