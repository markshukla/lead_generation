'use client';

import { useEffect } from 'react';
import {
    X,
    Pencil,
    Mail,
    Phone,
    MapPin,
    Link2,
    Clock,
    FileEdit,
    Activity,
    History,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import { benchpoolKeys } from '@/modules/benchpool/queryKeys';
import { StatusBadge } from '@/modules/benchpool/components/StatusBadge';
import { EmptyState } from '@/modules/benchpool/components/EmptyState';
import { DrawerSkeleton } from '@/modules/benchpool/components/LoadingSkeleton';
import { ResumeSection } from '@/modules/benchpool/components/ResumePreview';
import {
    formatCtc,
    formatDateShort,
    formatDateTime,
    formatRecruiterName,
    getAvatarColor,
    getInitials,
    SOURCE_LABELS,
} from '@/modules/benchpool/utils/formatters';
import { cn } from '@/lib/utils';

function InfoGrid({ items }: { items: { label: string; value: React.ReactNode }[] }) {
    return (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {items.map((item) => (
                <div key={item.label} className="rounded-lg bg-gray-50 px-3 py-2.5">
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{item.label}</dt>
                    <dd className="mt-0.5 text-sm font-medium text-gray-900">{item.value || '—'}</dd>
                </div>
            ))}
        </dl>
    );
}

function AdditionalInfoCards({ data }: { data?: Record<string, unknown> }) {
    const entries = Object.entries(data ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (entries.length === 0) {
        return <p className="text-sm text-gray-500">No additional information available.</p>;
    }
    return (
        <div className="space-y-2">
            {entries.map(([key, value]) => (
                <details
                    key={key}
                    className="group rounded-lg border border-gray-100 bg-white px-3 py-2 shadow-sm open:shadow-md"
                >
                    <summary className="cursor-pointer text-sm font-semibold capitalize text-gray-800">
                        {key.replace(/_/g, ' ')}
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs text-gray-600">
                        {typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}
                    </pre>
                </details>
            ))}
        </div>
    );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-400">{title}</h3>
            {children}
        </section>
    );
}

export function CandidateDrawer({
    candidate: listCandidate,
    open,
    onClose,
    onEdit,
    onPreviewResume,
    onReplaceResume,
    onDeleteResume,
    isDeletingResume,
}: {
    candidate: BenchPoolCandidate | null;
    open: boolean;
    onClose: () => void;
    onEdit: (candidate: BenchPoolCandidate) => void;
    onPreviewResume: (candidate: BenchPoolCandidate) => void;
    onReplaceResume: (candidate: BenchPoolCandidate) => void;
    onDeleteResume: (candidate: BenchPoolCandidate) => void;
    isDeletingResume?: boolean;
}) {
    const { data: detail, isLoading, isError, refetch } = useQuery({
        queryKey: benchpoolKeys.detail(listCandidate?.id ?? 'none'),
        queryFn: () => benchpoolService.getCandidate(listCandidate!.id),
        enabled: open && Boolean(listCandidate?.id),
    });

    const candidate = detail ?? listCandidate;

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    if (!open || !candidate) return null;

    const color = getAvatarColor(candidate.full_name);
    const initials = getInitials(candidate.full_name);

    return (
        <>
            <div
                className={cn(
                    'fixed inset-0 z-[95] bg-black/20 transition-opacity',
                    open ? 'opacity-100' : 'pointer-events-none opacity-0',
                )}
                onClick={onClose}
                aria-hidden
            />
            <aside
                role="dialog"
                aria-modal="true"
                aria-labelledby="benchpool-drawer-title"
                className={cn(
                    'fixed inset-y-0 right-0 z-[100] flex w-full max-w-lg flex-col border-l border-gray-200 bg-white shadow-[-8px_0_32px_rgba(0,0,0,0.08)] transition-transform duration-300 ease-out',
                    open ? 'translate-x-0' : 'translate-x-full',
                )}
            >
                <header className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
                    <div className="flex min-w-0 items-start gap-3">
                        <div
                            className={cn(
                                'flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                                color.bg,
                                color.text,
                            )}
                        >
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <h2 id="benchpool-drawer-title" className="truncate text-lg font-bold text-gray-900">
                                {candidate.full_name}
                            </h2>
                            <p className="truncate text-sm text-gray-500">
                                {candidate.current_designation || candidate.current_title || '—'}
                                {candidate.current_company ? ` at ${candidate.current_company}` : ''}
                            </p>
                            <div className="mt-2">
                                <StatusBadge status={candidate.status} />
                            </div>
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                        <button
                            type="button"
                            onClick={() => onEdit(candidate)}
                            aria-label="Edit candidate"
                            className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-purple-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                        >
                            <Pencil className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close drawer"
                            className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                        >
                            <X className="h-5 w-5" aria-hidden />
                        </button>
                    </div>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    {isLoading && !detail ? (
                        <DrawerSkeleton />
                    ) : isError ? (
                        <EmptyState
                            icon={Activity}
                            title="Could not load profile"
                            description="We couldn't fetch the full candidate details. Please try again."
                            action={
                                <button
                                    type="button"
                                    onClick={() => void refetch()}
                                    className="rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white"
                                >
                                    Retry
                                </button>
                            }
                        />
                    ) : (
                        <div className="space-y-4">
                            <SectionCard title="Contact">
                                <div className="space-y-2 text-sm">
                                    <p className="flex items-center gap-2 text-gray-700">
                                        <Mail className="h-4 w-4 text-gray-400" aria-hidden />
                                        {candidate.primary_email || '—'}
                                    </p>
                                    {candidate.phone ? (
                                        <p className="flex items-center gap-2 text-gray-700">
                                            <Phone className="h-4 w-4 text-gray-400" aria-hidden />
                                            {candidate.phone}
                                        </p>
                                    ) : null}
                                    {(candidate.current_location || candidate.preferred_location) && (
                                        <p className="flex items-center gap-2 text-gray-700">
                                            <MapPin className="h-4 w-4 text-gray-400" aria-hidden />
                                            {candidate.current_location}
                                            {candidate.preferred_location
                                                ? ` → ${candidate.preferred_location}`
                                                : ''}
                                        </p>
                                    )}
                                </div>
                            </SectionCard>

                            <SectionCard title="Professional Information">
                                <InfoGrid
                                    items={[
                                        { label: 'Current Role', value: candidate.current_designation || candidate.current_title },
                                        { label: 'Current Company', value: candidate.current_company },
                                        { label: 'Industry', value: candidate.industry_designation },
                                        { label: 'Applied For', value: candidate.designation_applied_for },
                                        { label: 'Experience', value: candidate.years_of_experience != null ? `${candidate.years_of_experience} years` : '—' },
                                        { label: 'Notice Period', value: candidate.notice_period },
                                        { label: 'Expected Joining', value: formatDateShort(candidate.expected_joining) },
                                        { label: 'Recruiter', value: formatRecruiterName(candidate.user) },
                                        { label: 'Source', value: SOURCE_LABELS[candidate.source ?? ''] ?? candidate.source },
                                    ]}
                                />
                            </SectionCard>

                            <SectionCard title="Compensation">
                                <InfoGrid
                                    items={[
                                        { label: 'Current CTC', value: formatCtc(candidate.current_ctc) },
                                        { label: 'Expected CTC', value: formatCtc(candidate.expected_ctc) },
                                    ]}
                                />
                            </SectionCard>

                            <SectionCard title="Skills">
                                {candidate.skills?.length ? (
                                    <div className="flex flex-wrap gap-1.5">
                                        {candidate.skills.map((skill) => (
                                            <span
                                                key={skill}
                                                className="rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-medium text-purple-700"
                                            >
                                                {skill}
                                            </span>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-sm text-gray-500">No skills listed.</p>
                                )}
                            </SectionCard>

                            <SectionCard title="Online Profiles">
                                <div className="space-y-2 text-sm">
                                    {[
                                        { label: 'LinkedIn', url: candidate.linkedin_url },
                                        { label: 'GitHub', url: candidate.github_url },
                                        { label: 'Portfolio', url: candidate.portfolio_url },
                                    ].map(({ label, url }) =>
                                        url ? (
                                            <a
                                                key={label}
                                                href={url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="flex items-center gap-2 text-purple-600 hover:underline"
                                            >
                                                <Link2 className="h-4 w-4" aria-hidden />
                                                {label}
                                            </a>
                                        ) : null,
                                    )}
                                    {!candidate.linkedin_url && !candidate.github_url && !candidate.portfolio_url ? (
                                        <p className="text-gray-500">No profiles linked.</p>
                                    ) : null}
                                </div>
                            </SectionCard>

                            <SectionCard title="Resume">
                                <ResumeSection
                                    candidateId={candidate.id}
                                    resumeUrl={candidate.resume}
                                    updatedAt={candidate.updated_at}
                                    onPreview={() => onPreviewResume(candidate)}
                                    onReplace={() => onReplaceResume(candidate)}
                                    onDelete={() => onDeleteResume(candidate)}
                                    isDeleting={isDeletingResume}
                                />
                            </SectionCard>

                            <SectionCard title="Documents">
                                {candidate.offer_letter ? (
                                    <p className="text-sm text-gray-700">Offer letter on file</p>
                                ) : (
                                    <p className="text-sm text-gray-500">No additional documents uploaded.</p>
                                )}
                            </SectionCard>

                            <SectionCard title="Additional Information">
                                <AdditionalInfoCards data={candidate.additional_information} />
                            </SectionCard>

                            <SectionCard title="Notes">
                                <EmptyState
                                    icon={FileEdit}
                                    title="No notes yet"
                                    description="Recruiter notes will appear here when the feature is available."
                                    className="py-8"
                                />
                            </SectionCard>

                            <SectionCard title="Activity">
                                <EmptyState
                                    icon={Activity}
                                    title="No activity yet"
                                    description="Candidate activity and interactions will show up here."
                                    className="py-8"
                                />
                            </SectionCard>

                            <SectionCard title="Timeline">
                                <div className="space-y-3 text-sm">
                                    <div className="flex items-start gap-2">
                                        <Clock className="mt-0.5 h-4 w-4 text-gray-400" aria-hidden />
                                        <div>
                                            <p className="font-medium text-gray-800">Created</p>
                                            <p className="text-gray-500">{formatDateTime(candidate.created_at)}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-2">
                                        <History className="mt-0.5 h-4 w-4 text-gray-400" aria-hidden />
                                        <div>
                                            <p className="font-medium text-gray-800">Last updated</p>
                                            <p className="text-gray-500">{formatDateTime(candidate.updated_at)}</p>
                                        </div>
                                    </div>
                                </div>
                            </SectionCard>
                        </div>
                    )}
                </div>
            </aside>
        </>
    );
}
