'use client';

import { useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
    ArrowLeft,
    CalendarDays,
    ExternalLink,
    Eye,
    FileEdit,
    Mail,
    Maximize2,
    Minimize2,
    Phone,
    SendHorizontal,
    X,
} from 'lucide-react';
import { WhatsAppBrandIcon } from '@/brand';
import { cn } from '@/lib/utils';
import { buildDetailHrefWithReturnTo } from '@/lib/navigation/backNavigation';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { StatusBadge } from '@/modules/benchpool/components/StatusBadge';
import {
    formatDateShort,
    formatRecruiterName,
    getAvatarColor,
    getInitials,
    summarizeList,
} from '@/modules/benchpool/utils/formatters';

export type ContactBenchPoolTab = 'email' | 'whatsapp' | 'notes' | 'calls' | 'calendar';

const tabs: { id: ContactBenchPoolTab; label: string }[] = [
    { id: 'email', label: 'Email' },
    { id: 'whatsapp', label: 'WhatsApp' },
    { id: 'notes', label: 'Notes' },
    { id: 'calls', label: 'Calls' },
    { id: 'calendar', label: 'Calendar' },
];

function TabIcon({ tab, className }: { tab: ContactBenchPoolTab; className?: string }) {
    if (tab === 'email') return <Mail className={className} />;
    if (tab === 'whatsapp') return <WhatsAppBrandIcon className={className} />;
    if (tab === 'notes') return <FileEdit className={className} />;
    if (tab === 'calls') return <Phone className={className} />;
    return <CalendarDays className={className} />;
}

function ContactTabPanelBody({ children }: { children: ReactNode }) {
    return <div className="min-h-0">{children}</div>;
}

function EmailPlaceholder({ candidateName }: { candidateName: string }) {
    return (
        <div className="grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
            <div className="min-h-0 overflow-y-auto overscroll-y-contain">
                <div className="border-b border-gray-100 px-4 py-3">
                    <p className="text-[13px] font-semibold text-gray-900">New message</p>
                </div>
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                    <Mail className="h-12 w-12 text-gray-200" aria-hidden />
                    <p className="text-[13px] leading-relaxed text-gray-600">
                        Email for bench pool candidates is coming soon. Messages to {candidateName} will appear here
                        once integration is available.
                    </p>
                </div>
            </div>
            <footer className="shrink-0 border-t border-gray-100 bg-white p-3">
                <div className="pointer-events-none rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 opacity-60">
                    <p className="text-[12px] text-gray-400">Compose email…</p>
                </div>
            </footer>
        </div>
    );
}

export function ContactBenchPoolPanel({
    candidate,
    initialTab = 'email',
    onClose,
    onViewCandidate,
    fullPage = false,
}: {
    candidate: BenchPoolCandidate;
    initialTab?: ContactBenchPoolTab;
    onClose: () => void;
    onViewCandidate?: () => void;
    fullPage?: boolean;
}) {
    const router = useRouter();
    const pathname = usePathname() ?? '/';
    const searchParams = useSearchParams();
    const [activeTab, setActiveTab] = useState<ContactBenchPoolTab>(initialTab);
    const color = getAvatarColor(candidate.full_name);
    const initials = getInitials(candidate.full_name);
    const skillsSummary = summarizeList(candidate.skills);
    const recruiterName = formatRecruiterName(candidate.user);
    const createdDate = formatDateShort(candidate.created_at);

    const footerLabel =
        activeTab === 'email'
            ? 'Send Email'
            : activeTab === 'whatsapp'
              ? 'Send WhatsApp'
              : activeTab === 'notes'
                ? 'Save Note'
                : activeTab === 'calls'
                  ? 'Log Call'
                  : 'Open Calendar';

    const contactPath = `/benchpool/${String(candidate.id)}/contact`;

    return (
        <div
            className={cn(
                'flex min-h-0 max-h-full min-w-0 flex-col self-stretch overflow-hidden bg-white',
                fullPage
                    ? 'w-full max-w-[1200px] shrink-0 rounded-2xl border border-gray-100 shadow-sm'
                    : 'fixed inset-y-0 right-0 z-[85] w-full max-w-[420px] lg:static lg:z-auto lg:w-[400px] xl:w-[420px] shrink-0 animate-in slide-in-from-right duration-300 rounded-l-2xl lg:rounded-l-none lg:rounded-r-2xl border border-gray-100 border-l-gray-200 shadow-[-8px_0_28px_rgba(0,0,0,0.12)] lg:shadow-[-8px_0_28px_rgba(0,0,0,0.05)]',
            )}
        >
            <header
                className={cn(
                    'flex shrink-0 items-center justify-between border-b border-pink-400 bg-pink-200 py-3',
                    fullPage ? 'px-6' : 'px-5',
                )}
            >
                <h3 className="text-[15px] font-bold leading-none text-gray-900">Contact Candidate</h3>
                <div className="flex items-center gap-0.5 text-gray-800">
                    <button
                        className="rounded-md p-1.5 transition hover:bg-pink-300/85 hover:text-gray-900"
                        type="button"
                        aria-label="View full candidate profile"
                        title="View full profile"
                        onClick={() => onViewCandidate?.()}
                    >
                        <Eye className="h-4 w-4" strokeWidth={2} />
                    </button>
                    <button
                        className="rounded-md p-1.5 transition hover:bg-pink-300/85 hover:text-gray-900"
                        type="button"
                        aria-label={fullPage ? 'Back' : 'Open full-page contact view'}
                        title={fullPage ? 'Back' : 'Expand to full page'}
                        onClick={() => {
                            if (fullPage) {
                                onClose();
                                return;
                            }
                            const search = searchParams.toString();
                            router.push(
                                buildDetailHrefWithReturnTo(
                                    contactPath,
                                    pathname,
                                    search ? `?${search}` : '',
                                ),
                            );
                        }}
                    >
                        {fullPage ? (
                            <Minimize2 className="h-4 w-4" strokeWidth={2} />
                        ) : (
                            <Maximize2 className="h-4 w-4" strokeWidth={2} />
                        )}
                    </button>
                    <button
                        onClick={onClose}
                        className="rounded-md p-1.5 transition hover:bg-pink-300/85 hover:text-gray-900"
                        type="button"
                        aria-label="Close"
                    >
                        <X className="h-4 w-4" strokeWidth={2} />
                    </button>
                </div>
            </header>

            <div
                id="contact-benchpool-profile"
                className={cn('shrink-0 border-b border-gray-100 bg-white py-3', fullPage ? 'px-6' : 'px-5')}
            >
                <div className="grid grid-cols-[minmax(0,1fr)_11.25rem] items-start gap-5">
                    <div className="flex min-w-0 gap-3">
                        <div
                            className={cn(
                                'flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-bold',
                                color.bg,
                                color.text,
                            )}
                        >
                            {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 gap-y-1">
                                <p className="text-[16px] font-bold leading-tight text-gray-900">{candidate.full_name}</p>
                                <StatusBadge status={candidate.status} />
                            </div>
                            <p className="mt-1 text-[12px] text-gray-500">
                                {candidate.current_title || candidate.industry_designation || 'No role specified'}
                            </p>
                            {candidate.linkedin_url ? (
                                <a
                                    href={candidate.linkedin_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-[#7C3AED] hover:text-[#6D28D9]"
                                >
                                    View LinkedIn Profile <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                            ) : null}
                            <p className="mt-2 text-[11px] text-gray-400">Bench Pool ID: {String(candidate.id)}</p>
                            {createdDate !== '—' ? (
                                <p className="mt-1 text-[11px] text-gray-400">Added: {createdDate}</p>
                            ) : null}
                        </div>
                    </div>
                    <dl className="min-w-0 space-y-2.5 text-[11px] leading-snug">
                        <div>
                            <dt className="font-medium text-gray-400">Email</dt>
                            <dd className="mt-0.5 break-all font-semibold text-gray-900">
                                {candidate.primary_email || '—'}
                            </dd>
                        </div>
                        <div>
                            <dt className="font-medium text-gray-400">Phone</dt>
                            <dd className="mt-0.5 font-semibold text-gray-900">{candidate.phone || '—'}</dd>
                        </div>
                        <div>
                            <dt className="font-medium text-gray-400">Recruiter</dt>
                            <dd className="mt-0.5 font-semibold text-gray-900">{recruiterName}</dd>
                        </div>
                        <div>
                            <dt className="font-medium text-gray-400">Skills</dt>
                            <dd className="mt-0.5 font-semibold text-gray-900">{skillsSummary.text || '—'}</dd>
                        </div>
                    </dl>
                </div>
            </div>

            <div className="flex shrink-0 border-b border-gray-100 px-5">
                {tabs.map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={cn(
                            'flex flex-1 items-center justify-center gap-1.5 border-b-2 px-1 py-2 text-[12px] font-semibold transition-colors first:pl-0 last:pr-0',
                            activeTab === tab.id
                                ? 'border-[#7C3AED] text-[#7C3AED]'
                                : 'border-transparent text-gray-500 hover:text-gray-700',
                        )}
                    >
                        <TabIcon tab={tab.id} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                    </button>
                ))}
            </div>

            {activeTab === 'email' ? (
                <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                    <EmailPlaceholder candidateName={candidate.full_name} />
                </div>
            ) : (
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-white px-4 py-4">
                    <ContactTabPanelBody>
                        {activeTab !== 'notes' ? (
                            <div className="flex items-center gap-2.5">
                                <div
                                    className={cn(
                                        'flex shrink-0 items-center justify-center rounded-full',
                                        activeTab === 'whatsapp'
                                            ? 'h-8 w-8 bg-white text-[#25D366]'
                                            : 'h-10 w-10 bg-purple-100 text-purple-700',
                                    )}
                                >
                                    <TabIcon
                                        tab={activeTab}
                                        className={cn(activeTab === 'whatsapp' ? 'h-8 w-8' : 'h-4 w-4')}
                                    />
                                </div>
                                <div>
                                    <p
                                        className={cn(
                                            'tracking-tight',
                                            activeTab === 'whatsapp'
                                                ? 'text-[18px] font-semibold text-slate-600'
                                                : 'text-[15px] font-bold text-gray-900',
                                        )}
                                    >
                                        {activeTab === 'whatsapp'
                                            ? 'WhatsApp'
                                            : activeTab === 'calls'
                                              ? 'Call activity'
                                              : 'Calendar'}
                                    </p>
                                    <p className="mt-1 text-[13px] leading-6 text-gray-500">
                                        {activeTab === 'whatsapp'
                                            ? `Start a quick WhatsApp conversation with ${candidate.full_name}. Use this space for outreach updates and follow-ups.`
                                            : activeTab === 'calls'
                                              ? `Track call attempts, outcomes, and callbacks for ${candidate.full_name}.`
                                              : `Review interview timing and calendar-related follow-ups for ${candidate.full_name}.`}
                                    </p>
                                </div>
                            </div>
                        ) : null}

                        {activeTab === 'notes' ? (
                            <div className="mt-5 rounded-xl border border-dashed border-purple-200 bg-purple-50/40 p-4 text-[13px] leading-6 text-gray-600">
                                Notes for bench pool candidates are coming soon.
                            </div>
                        ) : (
                            <>
                                <div className="mt-4 grid gap-3">
                                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                                            Primary contact
                                        </p>
                                        <p className="mt-2 text-[14px] font-semibold text-gray-900">
                                            {activeTab === 'calls'
                                                ? candidate.phone || '—'
                                                : activeTab === 'calendar'
                                                  ? formatDateShort(candidate.expected_joining)
                                                  : candidate.primary_email || '—'}
                                        </p>
                                    </div>
                                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                                            Current role
                                        </p>
                                        <p className="mt-2 text-[14px] font-semibold text-gray-900">
                                            {candidate.current_title || candidate.industry_designation || '—'}
                                        </p>
                                    </div>
                                </div>
                                <div className="mt-5 rounded-xl border border-dashed border-purple-200 bg-purple-50/40 p-4 text-[13px] leading-6 text-gray-600">
                                    {activeTab === 'whatsapp'
                                        ? 'No WhatsApp thread has been synced yet. Integration coming soon for bench pool candidates.'
                                        : activeTab === 'calls'
                                          ? 'No calls logged yet. Call logging for bench pool candidates is coming soon.'
                                          : 'No calendar action is connected yet. Scheduling for bench pool candidates is coming soon.'}
                                </div>
                            </>
                        )}
                    </ContactTabPanelBody>
                </div>
            )}

            <div className="flex shrink-0 items-center gap-2 border-t border-gray-100 bg-white px-4 py-2.5">
                <button
                    onClick={onClose}
                    type="button"
                    disabled={activeTab === 'email'}
                    className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-[12px] font-medium transition',
                        activeTab === 'email'
                            ? 'cursor-default text-gray-300'
                            : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700',
                    )}
                >
                    {activeTab === 'email' ? (
                        <>
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back
                        </>
                    ) : (
                        'Cancel'
                    )}
                </button>
                {activeTab !== 'notes' ? (
                    <button
                        type="button"
                        disabled
                        className="pointer-events-none ml-auto flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3.5 py-2 text-[12px] font-semibold text-white opacity-50 shadow-sm shadow-purple-200"
                    >
                        <SendHorizontal className="h-4 w-4" />
                        {footerLabel}
                    </button>
                ) : null}
            </div>
        </div>
    );
}
