'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
import {
    candidateService,
    type Candidate,
    type LinkedJobPosting,
} from '@/modules/candidates/services/candidateService';
import { CandidateStatusBadge } from '@/modules/candidates/components/CandidateStatusBadge';
import { getJobOwnerDisplay } from '@/modules/jobs/jobOwnerDisplay';
import { CandidateNotesPanel } from '@/modules/candidates/components/CandidateNotesPanel';
import {
    CandidateEmailPanel,
    type CandidateEmailPanelBackState,
} from '@/modules/candidates/components/email/CandidateEmailPanel';
import { ChatArea } from '@/components/whatsapp/ChatArea';
import { useWhatsAppEnabled } from '@/hooks/useWhatsAppEnabled';
import { useWhatsAppUnreadCount } from '@/hooks/useWhatsAppUnreadCount';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';

export type ContactPanelTab = 'email' | 'whatsapp' | 'notes' | 'calls' | 'calendar';

const AVATAR_COLORS = [
    { bg: 'bg-[#E0EDFF]', text: 'text-[#1E40AF]' },
    { bg: 'bg-[#D1FAE5]', text: 'text-[#065F46]' },
    { bg: 'bg-[#FCE7F3]', text: 'text-[#9D174D]' },
    { bg: 'bg-[#DCFCE7]', text: 'text-[#166534]' },
    { bg: 'bg-[#F3E8FF]', text: 'text-[#6B21A8]' },
    { bg: 'bg-[#FEF9C3]', text: 'text-[#854D0E]' },
];

const getAvatarColor = (name: string) => {
    const idx = (name.charCodeAt(0) + (name.charCodeAt(1) || 0)) % AVATAR_COLORS.length;
    return AVATAR_COLORS[idx];
};

const getInitials = (name: string) => {
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
};

const tabs: { id: ContactPanelTab; label: string }[] = [
    { id: 'email', label: 'Email' },
    { id: 'whatsapp', label: 'WhatsApp' },
    { id: 'notes', label: 'Notes' },
    { id: 'calls', label: 'Calls' },
    { id: 'calendar', label: 'Calendar' },
];

function TabIcon({ tab, className }: { tab: ContactPanelTab; className?: string }) {
    if (tab === 'email') return <Mail className={className} />;
    if (tab === 'whatsapp') return <WhatsAppBrandIcon className={className} />;
    if (tab === 'notes') return <FileEdit className={className} />;
    if (tab === 'calls') return <Phone className={className} />;
    return <CalendarDays className={className} />;
}

function formatAppliedDate(value?: string) {
    if (!value) return null;
    return new Date(value).toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
    });
}

function LinkedJobCoordinatorDisplay({ posting }: { posting: LinkedJobPosting }) {
    const coordinator = getJobOwnerDisplay(posting.candidate_coordinator);
    const company = posting.company_name?.trim() || '—';
    const jobTitle = posting.job_title?.trim() || '—';

    return (
        <div className="rounded-xl border border-gray-100 bg-gray-50 p-3.5">
            <p className="text-[13px] font-semibold text-gray-900">{company}</p>
            <p className="mt-0.5 text-[12px] text-gray-600">{jobTitle}</p>
            <div className="mt-3 border-t border-gray-200/80 pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    Candidate Coordinator
                </p>
                {coordinator.isUnassigned ? (
                    <p className="mt-1 text-[13px] font-semibold text-gray-700">Unassigned</p>
                ) : (
                    <div className="mt-1 space-y-0.5">
                        {coordinator.name ? (
                            <p className="text-[13px] font-semibold text-gray-900">{coordinator.name}</p>
                        ) : null}
                        {coordinator.email ? (
                            <p className="text-[12px] text-gray-600">{coordinator.email}</p>
                        ) : null}
                        {!coordinator.name && !coordinator.email ? (
                            <p className="text-[13px] font-semibold text-gray-700">Unassigned</p>
                        ) : null}
                    </div>
                )}
            </div>
        </div>
    );
}

/**
 * Inner shell for WhatsApp / Notes / Calls / Calendar tab bodies inside the scroll column.
 */
function ContactTabPanelBody({ children }: { children: ReactNode }) {
    return <div className="min-h-0">{children}</div>;
}

/** Let embedded ChatArea expand naturally so the panel scroll container owns scrolling. */
const WHATSAPP_PANEL_SCROLL_UNLOCK =
    '[&>div]:!h-auto [&>div]:!max-h-none [&>div]:!flex-none [&>div]:!overflow-visible [&>div>div]:!h-auto [&>div>div]:!max-h-none [&>div>div]:!flex-none [&>div>div]:!overflow-visible';

export function ContactCandidatePanel(props: {
    candidate: Candidate;
    initialTab?: ContactPanelTab;
    onClose: () => void;
    onViewCandidate?: () => void;
    onCandidateUpdated?: (updated: Candidate) => void;
    fullPage?: boolean;
}) {
    const panelKey = `${props.candidate.id}:${props.initialTab ?? 'email'}`;
    return <ContactCandidatePanelInner key={panelKey} {...props} />;
}

function ContactCandidatePanelInner({
    candidate,
    initialTab = 'email',
    onClose,
    onViewCandidate,
    fullPage = false,
}: {
    candidate: Candidate;
    initialTab?: ContactPanelTab;
    onClose: () => void;
    onViewCandidate?: () => void;
    onCandidateUpdated?: (updated: Candidate) => void;
    fullPage?: boolean;
}) {
    const router = useRouter();
    const pathname = usePathname() ?? '/';
    const searchParams = useSearchParams();
    const [activeTab, setActiveTab] = useState<ContactPanelTab>(initialTab);
    /** Notes live in the notes API; fetch detail for full profile + documents */
    const [hydrated, setHydrated] = useState<Candidate>(candidate);
    const [whatsappContact, setWhatsappContact] = useState<{ id: number; name: string; phone_number: string } | null>(null);
    const { data: whatsAppEnabled } = useWhatsAppEnabled();
    const { mutate: mutateUnreadCount } = useWhatsAppUnreadCount();
    const emailBackRef = useRef<CandidateEmailPanelBackState>({
        canBack: false,
        back: () => {},
    });
    const [emailCanBack, setEmailCanBack] = useState(false);

    const handleEmailBackState = useCallback((state: CandidateEmailPanelBackState) => {
        emailBackRef.current = state;
        setEmailCanBack(state.canBack);
    }, []);

    const color = getAvatarColor(hydrated.full_name);
    const initials = getInitials(hydrated.full_name);
    const appliedDate = formatAppliedDate(hydrated.date_applied);
    const visibleEmailCanBack = activeTab === 'email' ? emailCanBack : false;

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const d = await candidateService.getCandidate(candidate.id);
                if (!cancelled) setHydrated(d);
            } catch {
                if (!cancelled) setHydrated(candidate);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [candidate]);

    useEffect(() => {
        if (!whatsAppEnabled || activeTab !== 'whatsapp' || !hydrated.phone || whatsappContact) {
            return;
        }
        let cancelled = false;
        apiClient
            .post(API_ROUTES.whatsapp.contactGetOrCreateByPhone, {
                phone_number: hydrated.phone,
                name: hydrated.full_name || 'Candidate',
            })
            .then((res) => {
                if (cancelled) return;
                const contactData = res.data;
                setWhatsappContact(contactData);
                if (contactData.unread > 0) {
                    apiClient
                        .post(API_ROUTES.whatsapp.contactMarkRead(contactData.id))
                        .then(() => mutateUnreadCount())
                        .catch(() => undefined);
                }
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [activeTab, hydrated.phone, hydrated.full_name, mutateUnreadCount, whatsAppEnabled, whatsappContact]);

    const interviewTimeShort = hydrated.interview_schedule
        ? hydrated.interview_schedule.split(' - ')[0]?.trim() || hydrated.interview_schedule
        : null;
    const linkedJobPostings = hydrated.linked_job_postings ?? [];

    const footerLabel = activeTab === 'email'
        ? 'Send Email'
        : activeTab === 'whatsapp'
            ? 'Send WhatsApp'
            : activeTab === 'notes'
                ? 'Save Note'
                : activeTab === 'calls'
                    ? 'Log Call'
                    : 'Open Calendar';

    const contactPath = `/candidates/${String(hydrated.id)}/contact`;

    return (
        <div
            className={cn(
                /* self-stretch + min-h-0: fill row height beside table; inner flex-1 can scroll */
                'flex min-h-0 max-h-full min-w-0 flex-col self-stretch overflow-hidden bg-white',
                fullPage
                    ? 'w-full max-w-[1200px] shrink-0 rounded-2xl border border-gray-100 shadow-sm'
                    : 'fixed inset-y-0 right-0 z-[85] w-full max-w-[420px] lg:static lg:z-auto lg:w-[400px] xl:w-[420px] shrink-0 animate-in slide-in-from-right duration-300 rounded-l-2xl lg:rounded-l-none lg:rounded-r-2xl border border-gray-100 border-l-gray-200 shadow-[-8px_0_28px_rgba(0,0,0,0.12)] lg:shadow-[-8px_0_28px_rgba(0,0,0,0.05)]'
            )}
        >
            {/* Header */}
            <header
                className={cn(
                    'flex shrink-0 items-center justify-between border-b border-pink-400 bg-pink-200 py-3',
                    fullPage ? 'px-6' : 'px-5'
                )}
            >
                <h3 className="text-[15px] font-bold leading-none text-gray-900">Contact Candidate</h3>
                <div className="flex items-center gap-0.5 text-gray-800">
                    <button
                        className="rounded-md p-1.5 transition hover:bg-pink-300/85 hover:text-gray-900"
                        type="button"
                        aria-label="View full candidate profile"
                        title="View full profile"
                        onClick={() => {
                            if (onViewCandidate) {
                                onViewCandidate();
                                return;
                            }
                            document.getElementById('contact-candidate-profile')?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'start',
                            });
                        }}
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

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]">
            {/* Profile — scrolls with tab content */}
            <div
                id="contact-candidate-profile"
                className={cn('border-b border-gray-100 bg-white py-3', fullPage ? 'px-6' : 'px-5')}
            >
                <div className="grid grid-cols-[minmax(0,1fr)_11.25rem] items-start gap-5">
                    <div className="flex min-w-0 gap-3">
                        <div
                            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-bold ${color.bg} ${color.text}`}
                        >
                            {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 gap-y-1">
                                <p className="text-[16px] font-bold leading-tight text-gray-900">{hydrated.full_name}</p>
                                <CandidateStatusBadge status={hydrated.status} />
                            </div>
                            <p className="mt-1 text-[12px] text-gray-500">
                                {hydrated.current_title || hydrated.job_applied_for || 'No role specified'}
                            </p>
                            {hydrated.linkedin_profile ? (
                                <a
                                    href={hydrated.linkedin_profile}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-[#7C3AED] hover:text-[#6D28D9]"
                                >
                                    View LinkedIn Profile <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                            ) : null}
                            <p className="mt-2 text-[11px] text-gray-400">Applicant ID: {String(hydrated.id)}</p>
                            {appliedDate ? (
                                <p className="mt-1 text-[11px] text-gray-400">Applied: {appliedDate}</p>
                            ) : null}
                        </div>
                    </div>
                    <dl className="min-w-0 space-y-2.5 text-[11px] leading-snug">
                        <div>
                            <dt className="font-medium text-gray-400">Email</dt>
                            <dd className="mt-0.5 break-all font-semibold text-gray-900">{hydrated.primary_email || '—'}</dd>
                        </div>
                        <div>
                            <dt className="font-medium text-gray-400">Phone</dt>
                            <dd className="mt-0.5 font-semibold text-gray-900">{hydrated.phone || '—'}</dd>
                        </div>
                        <div>
                            <dt className="font-medium text-gray-400">Interview Time</dt>
                            <dd className="mt-0.5 font-semibold text-gray-900">{interviewTimeShort || '—'}</dd>
                        </div>
                        <div>
                            <dt className="font-medium text-gray-400">Interviews</dt>
                            <dd className="mt-0.5 font-semibold text-gray-900">{hydrated.interviews_count ?? 0}</dd>
                        </div>
                    </dl>
                </div>

                {linkedJobPostings.length > 0 ? (
                    <div className="mt-4 border-t border-gray-100 pt-4">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                            Linked Job Postings
                        </p>
                        <div className="mt-2 space-y-2">
                            {linkedJobPostings.map((posting) => (
                                <LinkedJobCoordinatorDisplay
                                    key={posting.job_description_id}
                                    posting={posting}
                                />
                            ))}
                        </div>
                    </div>
                ) : null}
            </div>

            <div
                className={cn(
                    'sticky top-0 z-10 flex border-b border-gray-100 bg-white',
                    fullPage ? 'px-6' : 'px-5',
                )}
            >
                {tabs.map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={cn(
                            'flex flex-1 items-center justify-center gap-1.5 border-b-2 px-1 py-2 text-[12px] font-semibold transition-colors first:pl-0 last:pr-0',
                            activeTab === tab.id
                                ? 'border-[#7C3AED] text-[#7C3AED]'
                                : 'border-transparent text-gray-500 hover:text-gray-700'
                        )}
                    >
                        <TabIcon tab={tab.id} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                    </button>
                ))}
            </div>

            {activeTab === 'email' ? (
                <div className="flex min-h-[min(520px,calc(100vh-12rem))] min-w-0 flex-col bg-white">
                    <CandidateEmailPanel
                        candidateId={Number(hydrated.id)}
                        fullPage={fullPage}
                        onBackStateChange={handleEmailBackState}
                    />
                </div>
            ) : activeTab === 'whatsapp' && whatsAppEnabled ? (
                <div className={cn('bg-[#efeae2]', WHATSAPP_PANEL_SCROLL_UNLOCK)}>
                    {whatsappContact ? (
                        <ChatArea contact={whatsappContact} hideHeader={true} />
                    ) : (
                        <div className="flex min-h-[12rem] items-center justify-center p-6 text-center text-sm text-[#647c90]">
                            {hydrated.phone ? 'Loading WhatsApp chat...' : 'Candidate has no phone number.'}
                        </div>
                    )}
                </div>
            ) : (
                <div className="bg-white px-4 py-4">
                    <ContactTabPanelBody>
                        {activeTab !== 'notes' ? (
                            <div className="flex items-center gap-2.5">
                                <div
                                    className={cn(
                                        'flex shrink-0 items-center justify-center rounded-full',
                                        activeTab === 'whatsapp'
                                            ? 'h-8 w-8 bg-white text-[#25D366]'
                                            : 'h-10 w-10 bg-purple-100 text-purple-700'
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
                                                : 'text-[15px] font-bold text-gray-900'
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
                                            ? `Start a quick WhatsApp conversation with ${hydrated.full_name}. Use this space for outreach updates and follow-ups.`
                                            : activeTab === 'calls'
                                                ? `Track call attempts, outcomes, and callbacks for ${hydrated.full_name}.`
                                                : `Review interview timing and calendar-related follow-ups for ${hydrated.full_name}.`}
                                    </p>
                                </div>
                            </div>
                        ) : null}

                        {activeTab === 'notes' ? (
                            <div className="mt-5">
                                <CandidateNotesPanel
                                    candidateId={hydrated.id}
                                    textareaId="contact-candidate-notes"
                                />
                            </div>
                        ) : (
                            <>
                                <div className="mt-4 grid gap-3">
                                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Primary contact</p>
                                        <p className="mt-2 text-[14px] font-semibold text-gray-900">
                                            {activeTab === 'calls'
                                                ? hydrated.phone || '-'
                                                : activeTab === 'calendar'
                                                    ? hydrated.interview_schedule || 'No interview scheduled'
                                                    : hydrated.primary_email || '-'}
                                        </p>
                                    </div>
                                    <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Current role</p>
                                        <p className="mt-2 text-[14px] font-semibold text-gray-900">{hydrated.current_title || hydrated.job_applied_for || '-'}</p>
                                    </div>
                                </div>
                                <div className="mt-5 rounded-xl border border-dashed border-purple-200 bg-purple-50/40 p-4 text-[13px] leading-6 text-gray-600">
                                    {activeTab === 'whatsapp'
                                        ? 'No WhatsApp thread has been synced yet. Start a message to mirror the Figma panel flow.'
                                        : activeTab === 'calls'
                                            ? 'No calls logged yet. Use the action button below to record the next call.'
                                            : 'No calendar action is connected yet. Use this tab for interview scheduling and follow-up reminders.'}
                                </div>
                            </>
                        )}
                    </ContactTabPanelBody>
                </div>
            )}
            </div>

            <div
                className={cn(
                    'flex shrink-0 items-center gap-2 border-t border-gray-100 bg-white py-2.5',
                    fullPage ? 'px-6' : 'px-4'
                )}
            >
                <button
                    onClick={() => {
                        if (activeTab === 'email') {
                            if (visibleEmailCanBack) {
                                emailBackRef.current.back();
                            }
                            return;
                        }
                        onClose();
                    }}
                    type="button"
                    disabled={activeTab === 'email' && !visibleEmailCanBack}
                    className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-[12px] font-medium transition',
                        activeTab === 'email' && !visibleEmailCanBack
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
                {activeTab !== 'notes' && activeTab !== 'email' && !(whatsAppEnabled && activeTab === 'whatsapp') ? (
                    <>
                        <button
                            type="button"
                            disabled
                            className="pointer-events-none ml-auto flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-[12px] font-semibold text-gray-900 opacity-40 shadow-sm"
                        >
                            <FileEdit className="h-4 w-4 text-gray-400" />
                            Save Draft
                        </button>
                        <button
                            type="button"
                            disabled
                            className="flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3.5 py-2 text-[12px] font-semibold text-white opacity-50 shadow-sm shadow-purple-200"
                        >
                            <SendHorizontal className="h-4 w-4" />
                            {footerLabel}
                        </button>
                    </>
                ) : null}
            </div>
        </div>
    );
}
