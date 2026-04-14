'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
    CalendarDays,
    Check,
    ExternalLink,
    Eye,
    FileEdit,
    Inbox,
    Loader2,
    Mail,
    Maximize2,
    Minimize2,
    Phone,
    Reply,
    SendHorizontal,
    X,
} from 'lucide-react';
import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { cn } from '@/lib/utils';
import { extractValidationFieldErrors, getApiError, unwrapApiResponse } from '@/lib/apiUtils';
import { candidateService, type Candidate } from '@/modules/candidates/services/candidateService';
import { C } from '@/modules/candidates/validation/candidateValidation';

export type ContactPanelTab = 'email' | 'whatsapp' | 'notes' | 'calls' | 'calendar';

const WhatsAppIcon = ({ className }: { className?: string }) => (
    <svg className={className} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#25D366" />
        <path
            d="M23.09 19.12c-.3-.15-1.78-.88-2.06-.98-.28-.1-.49-.15-.69.15-.2.3-.78.98-.96 1.18-.18.2-.36.23-.66.08-.3-.15-1.28-.47-2.43-1.5-.9-.8-1.51-1.79-1.68-2.1-.18-.3-.02-.47.13-.61.14-.14.3-.36.45-.54.15-.18.2-.3.3-.51.1-.2.05-.38-.03-.53-.08-.15-.69-1.67-.94-2.28-.24-.59-.49-.51-.68-.52h-.58c-.2 0-.53.08-.81.39-.28.3-1.06 1.04-1.06 2.56 0 1.51 1.09 2.97 1.24 3.17.15.2 2.13 3.28 5.17 4.6.72.31 1.29.5 1.74.64.73.23 1.4.2 1.92.12.58-.09 1.79-.74 2.04-1.46.25-.72.25-1.35.18-1.47-.07-.13-.28-.2-.58-.35Z"
            fill="white"
        />
        <path
            d="M16 6.5c-5.22 0-9.45 4.19-9.45 9.35 0 1.66.44 3.29 1.27 4.72l-1.06 3.82 3.93-1.03a9.58 9.58 0 0 0 5.31 1.59c5.22 0 9.45-4.19 9.45-9.35S21.22 6.5 16 6.5Zm0 16.76c-1.73 0-3.43-.47-4.91-1.37l-.35-.21-2.33.61.63-2.26-.23-.36a7.95 7.95 0 0 1-1.22-4.23c0-4.25 3.49-7.71 7.77-7.71s7.77 3.46 7.77 7.71-3.49 7.82-7.77 7.82Z"
            fill="white"
        />
    </svg>
);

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

const STATUS_CONFIG: Record<string, { label: string; dot: string; bg: string; text: string }> = {
    new: { label: 'New', dot: 'bg-slate-400', bg: 'bg-slate-100', text: 'text-slate-600' },
    contacted: { label: 'Contacted', dot: 'bg-sky-500', bg: 'bg-sky-100', text: 'text-sky-700' },
    responded: { label: 'Responded', dot: 'bg-teal-500', bg: 'bg-teal-100', text: 'text-teal-700' },
    screening: { label: 'Screening', dot: 'bg-amber-500', bg: 'bg-amber-100', text: 'text-amber-700' },
    submitted: { label: 'Submitted', dot: 'bg-blue-500', bg: 'bg-blue-100', text: 'text-blue-700' },
    shortlisted: { label: 'Shortlisted', dot: 'bg-violet-500', bg: 'bg-violet-100', text: 'text-violet-700' },
    interviewing: { label: 'Interview', dot: 'bg-purple-600', bg: 'bg-purple-100', text: 'text-purple-700' },
    offer: { label: 'Offer', dot: 'bg-green-500', bg: 'bg-green-100', text: 'text-green-700' },
    hired: { label: 'Hired', dot: 'bg-emerald-600', bg: 'bg-emerald-100', text: 'text-emerald-700' },
    rejected: { label: 'Rejected', dot: 'bg-red-500', bg: 'bg-red-100', text: 'text-red-600' },
    archived: { label: 'Archived', dot: 'bg-stone-400', bg: 'bg-stone-100', text: 'text-stone-500' },
};

const StatusBadge = ({ status }: { status: string }) => {
    const key = (status || '').toLowerCase();
    const cfg = STATUS_CONFIG[key] ?? { label: status || 'Unknown', dot: 'bg-gray-400', bg: 'bg-gray-100', text: 'text-gray-600' };
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold ${cfg.bg} ${cfg.text}`}>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} />
            {cfg.label}
        </span>
    );
};

type InboxMessage = {
    id: number;
    sender: string;
    role?: string;
    initials: string;
    color: { bg: string; text: string };
    subject: string;
    preview: string;
    time: string;
    /** Full timestamp line under preview (Figma-style) */
    sentAt: string;
    status: 'Sent' | 'Draft';
    body: string[];
};

type CandidateNote = {
    id: number;
    candidate: number;
    note: string;
    created_at: string;
    updated_at: string;
};

type CandidateNotesListPayload =
    | CandidateNote[]
    | { count?: number; results?: CandidateNote[]; next?: string | null; previous?: string | null };

function formatNoteTimestamp(value?: string) {
    if (!value) return '';
    try {
        return new Date(value).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
        });
    } catch {
        return value;
    }
}

const THREADS: InboxMessage[] = [
    {
        id: 1,
        sender: 'Hiring Team',
        initials: 'HT',
        color: { bg: 'bg-purple-100', text: 'text-purple-700' },
        subject: 'Interview Invitation - Software Engineer',
        preview: 'Thank you for your application. We would like to invite you for the next round.',
        time: '10:30 AM',
        sentAt: '2026-01-20 10:30 AM',
        status: 'Sent',
        body: [
            'Hi Olivia,',
            'Thank you for your application for the Software Engineer position. We were impressed with your background and would like to invite you for an interview.',
            'Please let us know your availability for next week so we can schedule a convenient time.',
            'Best regards,',
            'Hiring Team',
        ],
    },
    {
        id: 2,
        sender: 'John K.',
        role: 'HR Team',
        initials: 'JK',
        color: { bg: 'bg-blue-100', text: 'text-blue-700' },
        subject: 'Job Offer - Data Analyst',
        preview: 'We are pleased to offer you the position of Data Analyst and would like to discuss next steps.',
        time: 'Yesterday',
        sentAt: '2026-01-22 11:00 AM',
        status: 'Draft',
        body: [
            'Hi Olivia,',
            'We are pleased to extend an offer for the Data Analyst position. Please review the attached details and let us know if you have any questions.',
            'We would love to welcome you to the team.',
            'Kind regards,',
            'John',
        ],
    },
    {
        id: 3,
        sender: 'Laura M.',
        role: 'Recruitment Team',
        initials: 'LM',
        color: { bg: 'bg-green-100', text: 'text-green-700' },
        subject: 'Follow-Up - UX Designer',
        preview: 'We wanted to follow up regarding your application and hear about your current availability.',
        time: 'Jan 25',
        sentAt: '2026-01-25 1:15 PM',
        status: 'Sent',
        body: [
            'Hi Olivia,',
            'Just following up on your recent application. We would be happy to hear more about your current availability and interest in the role.',
            'Reply to this email and we will move things forward from there.',
            'Thanks,',
            'Laura',
        ],
    },
];

const tabs: { id: ContactPanelTab; label: string }[] = [
    { id: 'email', label: 'Email' },
    { id: 'whatsapp', label: 'WhatsApp' },
    { id: 'notes', label: 'Notes' },
    { id: 'calls', label: 'Calls' },
    { id: 'calendar', label: 'Calendar' },
];

function TabIcon({ tab, className }: { tab: ContactPanelTab; className?: string }) {
    if (tab === 'email') return <Mail className={className} />;
    /** Brand green when inactive; active tab uses parent purple via currentColor */
    if (tab === 'whatsapp') return <WhatsAppIcon className={className} />;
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

export function ContactCandidatePanel({
    candidate,
    initialTab = 'email',
    onClose,
    onViewCandidate,
    onCandidateUpdated,
    fullPage = false,
}: {
    candidate: Candidate;
    initialTab?: ContactPanelTab;
    onClose: () => void;
    /** Eye icon: open full candidate profile (e.g. edit modal on parent page) */
    onViewCandidate?: () => void;
    /** After notes (or other) saves — refresh list / panel with server data */
    onCandidateUpdated?: (updated: Candidate) => void;
    /** Full-page layout (split inbox + message) — used from /candidates/[id]/contact */
    fullPage?: boolean;
}) {
    const router = useRouter();
    const [activeTab, setActiveTab] = useState<ContactPanelTab>(initialTab);
    const [selectedMessageId, setSelectedMessageId] = useState<number>(THREADS[0].id);
    /** List rows omit `notes`; fetch detail for accurate notes + profile */
    const [hydrated, setHydrated] = useState<Candidate>(candidate);
    const [notesHistory, setNotesHistory] = useState<CandidateNote[]>([]);
    const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
    const [notesMode, setNotesMode] = useState<'view' | 'create' | 'edit'>('view');
    const [notesText, setNotesText] = useState('');
    const [notesLoading, setNotesLoading] = useState(false);
    const [notesSaving, setNotesSaving] = useState(false);
    const [notesError, setNotesError] = useState<string | null>(null);
    const [notesSaveSuccess, setNotesSaveSuccess] = useState(false);
    const notesSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const notesTextareaRef = useRef<HTMLTextAreaElement>(null);

    const color = getAvatarColor(hydrated.full_name);
    const initials = getInitials(hydrated.full_name);
    const appliedDate = formatAppliedDate(hydrated.date_applied);

    useEffect(() => {
        setActiveTab(initialTab);
    }, [initialTab, candidate.id]);

    useEffect(() => {
        setSelectedMessageId(THREADS[0].id);
    }, [candidate.id]);

    useEffect(() => {
        setHydrated(candidate);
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
    }, [candidate.id]);

    const loadNotes = useCallback(async () => {
        setNotesLoading(true);
        setNotesError(null);
        try {
            const response = await apiClient.get(API_ROUTES.notes.list, {
                params: { candidate: candidate.id },
            });
            const data = unwrapApiResponse<CandidateNotesListPayload>(response.data);
            const rows = Array.isArray(data) ? data : Array.isArray(data.results) ? data.results : [];
            setNotesHistory(rows);
            const nextSelectedId = rows[0]?.id ?? null;
            setSelectedNoteId(nextSelectedId);
            setNotesMode('view');
            setNotesText(rows[0]?.note ?? '');
        } catch (err) {
            setNotesError(getApiError(err));
            setNotesHistory([]);
            setSelectedNoteId(null);
        } finally {
            setNotesLoading(false);
        }
    }, [candidate.id]);

    useEffect(() => {
        setNotesError(null);
        setNotesMode('view');
        setNotesText('');
        setSelectedNoteId(null);
        void loadNotes();
    }, [candidate.id, loadNotes]);

    useEffect(() => {
        if (notesMode !== 'view') return;
        const selected = notesHistory.find((note) => note.id === selectedNoteId) ?? null;
        setNotesText(selected?.note ?? '');
    }, [notesHistory, notesMode, selectedNoteId]);

    useEffect(() => {
        return () => {
            if (notesSuccessTimerRef.current) clearTimeout(notesSuccessTimerRef.current);
        };
    }, []);

    const selectedNote = notesHistory.find((note) => note.id === selectedNoteId) ?? null;
    const baselineNoteText = notesMode === 'edit' ? selectedNote?.note ?? '' : '';
    const notesUnsaved = notesMode !== 'view' && notesText !== baselineNoteText;

    const saveNotes = useCallback(async () => {
        const trimmed = notesText.trim();
        if (!trimmed) {
            setNotesError('Note cannot be blank.');
            return;
        }
        if (trimmed.length > C.notesMaxLength) {
            setNotesError(`Notes must be ${C.notesMaxLength.toLocaleString()} characters or fewer.`);
            return;
        }
        setNotesSaving(true);
        setNotesError(null);
        try {
            if (notesMode === 'create') {
                const response = await apiClient.post(API_ROUTES.notes.list, {
                    candidate: hydrated.id,
                    note: trimmed,
                });
                const created = unwrapApiResponse<CandidateNote>(response.data);
                setNotesHistory((prev) => [created, ...prev]);
                setSelectedNoteId(created.id);
                setNotesText(created.note);
            } else if (notesMode === 'edit' && selectedNote) {
                const response = await apiClient.patch(API_ROUTES.notes.detail(selectedNote.id), {
                    note: trimmed,
                });
                const updatedNote = unwrapApiResponse<CandidateNote>(response.data);
                setNotesHistory((prev) =>
                    prev.map((note) => (note.id === updatedNote.id ? updatedNote : note))
                );
                setSelectedNoteId(updatedNote.id);
                setNotesText(updatedNote.note);
            }
            setNotesMode('view');
            setNotesSaveSuccess(true);
            if (notesSuccessTimerRef.current) clearTimeout(notesSuccessTimerRef.current);
            notesSuccessTimerRef.current = setTimeout(() => {
                setNotesSaveSuccess(false);
                notesSuccessTimerRef.current = null;
            }, 4000);
        } catch (err: unknown) {
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const fields = extractValidationFieldErrors(data);
            setNotesError(fields.note || fields.notes || fields.general || getApiError(err));
        } finally {
            setNotesSaving(false);
        }
    }, [hydrated.id, notesMode, notesText, selectedNote]);

    const selectedMessage = THREADS.find((message) => message.id === selectedMessageId) ?? THREADS[0];
    const interviewTimeShort = hydrated.interview_schedule
        ? hydrated.interview_schedule.split(' - ')[0]?.trim() || hydrated.interview_schedule
        : null;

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
                    : 'w-[420px] shrink-0 animate-in slide-in-from-right duration-300 rounded-r-2xl border border-gray-100 border-l-gray-200 shadow-[-8px_0_28px_rgba(0,0,0,0.05)]'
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
                        aria-label={fullPage ? 'Back to candidates list' : 'Open full-page contact view'}
                        title={fullPage ? 'Back to list' : 'Expand to full page'}
                        onClick={() => {
                            if (fullPage) {
                                router.push('/candidates');
                                return;
                            }
                            router.push(contactPath);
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

            {/* Profile — white surface, one rhythm: px-5 aligns with header & tabs */}
            <div
                id="contact-candidate-profile"
                className={cn('shrink-0 border-b border-gray-100 bg-white py-3', fullPage ? 'px-6' : 'px-5')}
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
                                <StatusBadge status={hydrated.status} />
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
            </div>

            <div className={cn('flex shrink-0 border-b border-gray-100', fullPage ? 'px-6' : 'px-5')}>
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
                        <TabIcon
                            tab={tab.id}
                            className={cn(
                                'h-3.5 w-3.5 shrink-0',
                                tab.id === 'whatsapp' && activeTab !== tab.id && 'text-[#25D366]'
                            )}
                        />
                        <span className="truncate">{tab.label}</span>
                    </button>
                ))}
            </div>

            {activeTab === 'email' ? (
                fullPage ? (
                    <div className="flex min-h-0 min-w-0 flex-1 divide-x divide-gray-100 bg-white">
                        {/* Inbox column */}
                        <div className="flex w-[min(100%,300px)] min-w-[220px] max-w-[320px] shrink-0 flex-col bg-white">
                            <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-4 py-2.5">
                                <div className="flex items-center gap-2">
                                    <Inbox className="h-4 w-4 text-gray-500" />
                                    <span className="text-[13px] font-bold text-black">Inbox</span>
                                    <span className="text-[12px] text-gray-400">{THREADS.length} messages</span>
                                </div>
                                <button
                                    type="button"
                                    className="rounded-full bg-[#7C3AED] px-3 py-1 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-purple-700"
                                >
                                    + New
                                </button>
                            </div>
                            <div className="min-h-0 flex-1 overflow-y-auto">
                                {THREADS.map((message) => {
                                    const active = message.id === selectedMessage.id;
                                    return (
                                        <button
                                            key={message.id}
                                            type="button"
                                            onClick={() => setSelectedMessageId(message.id)}
                                            className={cn(
                                                'flex w-full items-start gap-2.5 border-b border-gray-100 px-4 py-3 text-left transition-colors',
                                                active
                                                    ? 'border-l-[3px] border-l-[#7C3AED] bg-purple-50/60 pl-[13px]'
                                                    : 'border-l-[3px] border-l-transparent bg-white hover:bg-gray-50'
                                            )}
                                        >
                                            <div
                                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${message.color.bg} ${message.color.text}`}
                                            >
                                                {message.initials}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-[12px] font-bold text-gray-900">{message.sender}</p>
                                                <p className="mt-0.5 line-clamp-2 text-[11px] font-medium leading-snug text-gray-600">
                                                    {message.subject}
                                                </p>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        {/* Message reader */}
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#F9FAFB]">
                            <div className="shrink-0 border-b border-gray-100 bg-white px-6 py-4">
                                <p className="text-[13px] text-gray-600">
                                    <span className="font-semibold text-gray-900">From</span>{' '}
                                    <span className="text-gray-800">{selectedMessage.sender}</span>
                                    <span className="mx-2 text-gray-300">·</span>
                                    <span className="font-semibold text-gray-900">To</span>{' '}
                                    <span className="text-gray-800">{hydrated.primary_email || '—'}</span>
                                </p>
                                <h2 className="mt-2 text-[17px] font-bold leading-snug text-gray-900">
                                    {selectedMessage.subject}
                                </h2>
                                <p className="mt-2 text-[12px] text-gray-400">
                                    {selectedMessage.sentAt} · Read
                                </p>
                            </div>
                            <div className="min-h-0 flex-1 overflow-y-auto bg-white">
                                <div className="space-y-3 px-6 py-5 text-[13px] leading-relaxed text-gray-700">
                                    {selectedMessage.body.map((para, i) => (
                                        <p key={i}>{para}</p>
                                    ))}
                                </div>
                            </div>
                            <div className="shrink-0 border-t border-gray-100 bg-white px-6 py-3">
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-100"
                                >
                                    <Reply className="h-3.5 w-3.5 shrink-0" />
                                    Reply
                                </button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-2">
                            <div className="flex items-center gap-2">
                                <Inbox className="h-4 w-4 text-gray-500" />
                                <span className="text-[13px] font-bold text-black">Inbox</span>
                                <span className="text-[12px] text-gray-400">{THREADS.length} messages</span>
                            </div>
                            <button
                                type="button"
                                className="rounded-full bg-[#7C3AED] px-3 py-1 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-purple-700"
                            >
                                + New
                            </button>
                        </div>

                        <div className="min-h-0 flex-1 overflow-y-auto bg-white px-0">
                            <div>
                                {THREADS.map((message) => {
                                    const active = message.id === selectedMessage.id;
                                    return (
                                        <button
                                            key={message.id}
                                            type="button"
                                            onClick={() => setSelectedMessageId(message.id)}
                                            className={cn(
                                                'flex w-full items-start gap-3 border-b border-gray-100 px-5 py-3.5 text-left transition-colors',
                                                active ? 'bg-purple-50/50' : 'bg-white hover:bg-gray-50'
                                            )}
                                        >
                                            <div
                                                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${message.color.bg} ${message.color.text}`}
                                            >
                                                {message.initials}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-[13px] font-bold text-gray-900">{message.sender}</p>
                                                {message.role && (
                                                    <p className="mt-0.5 text-[11px] font-medium text-gray-400">{message.role}</p>
                                                )}
                                                <p className="mt-1 text-[12px] font-semibold text-gray-800">{message.subject}</p>
                                                <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-gray-500">
                                                    {message.preview}
                                                </p>
                                                <p className="mt-2 text-[11px] text-gray-400">{message.sentAt}</p>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </>
                )
            ) : (
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-white px-4 py-4">
                    <div className="min-h-0">
                        <div className="flex items-center gap-2.5">
                            {activeTab === 'notes' ? (
                                <button
                                    type="button"
                                    aria-label="Focus notes editor"
                                    title="Edit notes"
                                    onClick={() => {
                                        notesTextareaRef.current?.focus({ preventScroll: false });
                                        notesTextareaRef.current?.scrollIntoView({
                                            block: 'nearest',
                                            behavior: 'smooth',
                                        });
                                    }}
                                    className={cn(
                                        'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-purple-100 text-purple-700 transition hover:bg-purple-200/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2'
                                    )}
                                >
                                    <TabIcon tab="notes" className="h-4 w-4" />
                                </button>
                            ) : (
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
                            )}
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
                                        : activeTab === 'notes'
                                            ? 'Candidate notes'
                                            : activeTab === 'calls'
                                                ? 'Call activity'
                                                : 'Calendar'}
                                </p>
                                <p className="mt-1 text-[13px] leading-6 text-gray-500">
                                    {activeTab === 'whatsapp'
                                        ? `Start a quick WhatsApp conversation with ${hydrated.full_name}. Use this space for outreach updates and follow-ups.`
                                        : activeTab === 'notes'
                                            ? `Capture recruiter notes, interview highlights, and next steps for ${hydrated.full_name}.`
                                            : activeTab === 'calls'
                                                ? `Track call attempts, outcomes, and callbacks for ${hydrated.full_name}.`
                                                : `Review interview timing and calendar-related follow-ups for ${hydrated.full_name}.`}
                                </p>
                            </div>
                        </div>

                        {activeTab === 'notes' ? (
                            <>
                                <div className="mt-5 overflow-hidden rounded-xl bg-slate-50/50">
                                    <div className="flex flex-wrap items-start justify-between gap-3 px-1 pb-3 pt-0.5 sm:px-0">
                                        <div className="min-w-0">
                                            <h4 className="text-[13px] font-semibold tracking-tight text-gray-900">
                                                Recruiter notes
                                            </h4>
                                            <p className="mt-0.5 text-[11px] leading-snug text-gray-500">
                                                Create new notes, edit an existing one, and review previous candidate note history.
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                                            {notesSaveSuccess ? (
                                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200/80">
                                                    <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />
                                                    Saved
                                                </span>
                                            ) : notesUnsaved ? (
                                                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200/90">
                                                    Unsaved changes
                                                </span>
                                            ) : (
                                                <span className="text-[11px] font-medium text-gray-400">All changes saved</span>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setNotesMode('create');
                                                    setSelectedNoteId(null);
                                                    setNotesText('');
                                                    setNotesError(null);
                                                    setNotesSaveSuccess(false);
                                                    requestAnimationFrame(() => notesTextareaRef.current?.focus());
                                                }}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-3 py-2 text-[12px] font-semibold text-[#7C3AED] shadow-sm transition hover:bg-purple-50"
                                            >
                                                + New
                                            </button>
                                            <button
                                                type="button"
                                                disabled={notesSaving || notesMode === 'view' || !notesText.trim()}
                                                onClick={() => void saveNotes()}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3 py-2 text-[12px] font-semibold text-white shadow-sm shadow-purple-200/80 transition hover:bg-purple-700 disabled:pointer-events-none disabled:opacity-50"
                                            >
                                                {notesSaving ? (
                                                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                                                ) : (
                                                    <SendHorizontal className="h-3.5 w-3.5 shrink-0" />
                                                )}
                                                Save
                                            </button>
                                        </div>
                                    </div>

                                    {notesMode !== 'view' ? (
                                        <div className="px-0 pb-1 pt-0">
                                            <label htmlFor="contact-candidate-notes" className="sr-only">
                                                Recruiter notes
                                            </label>
                                            <div className="rounded-xl bg-white p-0 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)]">
                                                <textarea
                                                    ref={notesTextareaRef}
                                                    id="contact-candidate-notes"
                                                    value={notesText}
                                                    onChange={(e) => {
                                                        setNotesText(e.target.value);
                                                        setNotesError(null);
                                                        setNotesSaveSuccess(false);
                                                    }}
                                                    placeholder="Interview feedback, salary discussion, follow-up tasks, internal comments…"
                                                    rows={9}
                                                    maxLength={C.notesMaxLength}
                                                    spellCheck
                                                    className="min-h-[200px] w-full resize-y rounded-[10px] border-0 bg-transparent px-3.5 py-3 text-[13px] leading-[1.55] text-gray-900 placeholder:text-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500/30"
                                                />
                                            </div>

                                            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                                <span className="text-[11px] text-gray-500">
                                                    {notesText.length.toLocaleString()} /{' '}
                                                    {C.notesMaxLength.toLocaleString()} characters
                                                </span>
                                                <span className="text-[11px] text-gray-400">
                                                    {notesUnsaved ? 'Unsaved changes' : 'Ready to save'}
                                                </span>
                                            </div>

                                            {notesError ? (
                                                <p className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700" role="alert">
                                                    {notesError}
                                                </p>
                                            ) : null}
                                        </div>
                                    ) : (
                                        <div className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-3 text-[12px] text-gray-500">
                                            Click <span className="font-semibold text-[#7C3AED]">+ New</span> to write a note, or select a note below and use <span className="font-semibold text-gray-700">Edit</span> on the right.
                                        </div>
                                    )}
                                </div>
                                <div className="mt-5">
                                    <div className="mb-2 flex items-center justify-between">
                                        <h5 className="text-[12px] font-semibold uppercase tracking-wide text-gray-500">Previous notes</h5>
                                        {notesLoading ? <span className="text-[11px] text-gray-400">Loading...</span> : null}
                                    </div>
                                    <div className="grid gap-2.5">
                                        {notesHistory.length === 0 ? (
                                            <div className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-3 text-[12px] text-gray-500">
                                                No saved notes yet. Click <span className="font-semibold text-[#7C3AED]">+ New</span> to create the first note.
                                            </div>
                                        ) : (
                                            notesHistory.map((note) => {
                                                const isSelected = selectedNoteId === note.id && notesMode !== 'create';
                                                return (
                                                    <div
                                                        key={note.id}
                                                        role="button"
                                                        tabIndex={0}
                                                        onClick={() => {
                                                            setSelectedNoteId(note.id);
                                                            setNotesMode('view');
                                                            setNotesText(note.note);
                                                            setNotesError(null);
                                                            setNotesSaveSuccess(false);
                                                        }}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' || e.key === ' ') {
                                                                e.preventDefault();
                                                                setSelectedNoteId(note.id);
                                                                setNotesMode('view');
                                                                setNotesText(note.note);
                                                                setNotesError(null);
                                                                setNotesSaveSuccess(false);
                                                            }
                                                        }}
                                                        className={cn(
                                                            'cursor-pointer rounded-xl border px-4 py-3 text-left transition',
                                                            isSelected
                                                                ? 'border-purple-300 bg-purple-50/70'
                                                                : 'border-gray-100 bg-white hover:bg-gray-50'
                                                        )}
                                                    >
                                                        <div className="flex items-start justify-between gap-3">
                                                            <p className="min-w-0 flex-1 line-clamp-2 text-[13px] font-medium leading-6 text-gray-800">
                                                                {note.note}
                                                            </p>
                                                            <div className="flex shrink-0 items-center gap-2">
                                                                <span className="shrink-0 text-[11px] text-gray-400">
                                                                    {formatNoteTimestamp(note.updated_at || note.created_at)}
                                                                </span>
                                                                {isSelected ? (
                                                                    <button
                                                                        type="button"
                                                                        disabled={notesSaving}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setNotesMode('edit');
                                                                            setNotesText(note.note);
                                                                            setNotesError(null);
                                                                            setNotesSaveSuccess(false);
                                                                            requestAnimationFrame(() =>
                                                                                notesTextareaRef.current?.focus()
                                                                            );
                                                                        }}
                                                                        className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:pointer-events-none disabled:opacity-40"
                                                                    >
                                                                        <FileEdit className="h-3 w-3 shrink-0" />
                                                                        Edit
                                                                    </button>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                                <div className="mt-5 grid gap-2.5">
                                    <div className="rounded-xl bg-gray-50/80 px-4 py-3">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Primary contact</p>
                                        <p className="mt-1.5 text-[14px] font-semibold text-gray-900">{hydrated.primary_email || '-'}</p>
                                    </div>
                                    <div className="rounded-xl bg-gray-50/80 px-4 py-3">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Current role</p>
                                        <p className="mt-1.5 text-[14px] font-semibold text-gray-900">{hydrated.current_title || hydrated.job_applied_for || '-'}</p>
                                    </div>
                                </div>
                            </>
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
                    </div>
                </div>
            )}

            <div
                className={cn(
                    'flex shrink-0 items-center gap-2 border-t border-gray-100 bg-white py-2.5',
                    fullPage ? 'px-6' : 'px-4'
                )}
            >
                <button
                    onClick={onClose}
                    type="button"
                    className="rounded-lg px-2 py-2 text-[12px] font-medium text-gray-500 transition hover:bg-gray-50 hover:text-gray-700"
                >
                    Cancel
                </button>
                {activeTab !== 'notes' ? (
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
