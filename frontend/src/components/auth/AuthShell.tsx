import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, Briefcase, Users, CalendarCheck2 } from 'lucide-react';
import { AppLogo } from '@/brand';
import type { ReactNode } from 'react';

type AuthShellProps = {
    backHref?: string;
    backLabel?: string;
    badgeText?: string;
    headlinePrefix?: string;
    headlineAccent?: string;
    description?: string;
    children: ReactNode;
    footer?: ReactNode;
};

const WORKFLOW_ROWS = [
    { icon: Users, label: 'Candidate Registry', meta: 'Resumes, skills & availability' },
    { icon: Briefcase, label: 'Client Requisitions', meta: 'Open roles & hiring pipelines' },
    { icon: CalendarCheck2, label: 'Interview Coordination', meta: 'Scheduling & candidate tracking' },
] as const;

export function AuthShell({
    backHref,
    backLabel = 'Back',
    badgeText = 'Enterprise Recruitment',
    headlinePrefix = 'Hire faster,',
    headlineAccent = 'lead smarter.',
    description = 'Manage candidates, requisitions, client pipelines, and structured outreach from one unified workspace.',
    children,
    footer,
}: AuthShellProps) {
    return (
        <main className="min-h-[100dvh] bg-[var(--page)] px-3 py-4 text-[var(--text)] sm:px-6 sm:py-6 lg:px-8 flex items-center">
            <div className="motion-page mx-auto grid w-full min-h-[calc(100dvh-48px)] max-w-6xl overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] lg:grid-cols-[1.05fr_0.95fr]">
                {/* Left Form Panel */}
                <section className="relative flex flex-col items-center justify-center p-6 sm:p-10 lg:p-12 bg-[var(--surface)]">
                    <div className="w-full max-w-md space-y-6">
                        <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
                            <AppLogo variant="sidebar" />
                            {backHref && (
                                <Link
                                    href={backHref}
                                    className="inline-flex items-center text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors"
                                >
                                    <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                                    {backLabel}
                                </Link>
                            )}
                        </div>

                        {children}

                        {footer && <div className="pt-2">{footer}</div>}
                    </div>
                </section>

                {/* Right Editorial Architectural Panel */}
                <section
                    className="relative hidden lg:flex flex-col justify-between overflow-hidden p-10 text-white border-l border-[var(--border)]"
                    style={{
                        background:
                            'linear-gradient(155deg, #0f172a 0%, #132a2e 55%, #0f3f3c 100%)',
                    }}
                >
                    <div
                        className="pointer-events-none absolute inset-0 opacity-20"
                        style={{
                            backgroundImage:
                                'linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px)',
                            backgroundSize: '36px 36px',
                        }}
                    />

                    <div className="relative z-10 flex h-full flex-col justify-between">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-200/80">
                                {badgeText}
                            </span>
                            <AppLogo variant="auth" />
                        </div>

                        <div className="my-auto space-y-7">
                            <div>
                                <h1 className="text-[2.15rem] font-bold leading-[1.15] tracking-tight text-white">
                                    {headlinePrefix}{' '}
                                    <span className="text-teal-300">{headlineAccent}</span>
                                </h1>
                                <p className="mt-4 text-sm leading-relaxed text-slate-300 max-w-md">
                                    {description}
                                </p>
                            </div>

                            <div className="rounded-[var(--radius-lg)] border border-white/12 bg-white/[0.06] divide-y divide-white/10 backdrop-blur-sm">
                                {WORKFLOW_ROWS.map((row) => {
                                    const Icon = row.icon;
                                    return (
                                        <div
                                            key={row.label}
                                            className="flex items-center justify-between px-4 py-3.5 transition-colors hover:bg-white/[0.04]"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-white/10 text-teal-300">
                                                    <Icon className="h-4 w-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-semibold text-white truncate">
                                                        {row.label}
                                                    </p>
                                                    <p className="text-[11px] text-slate-300/80 truncate">
                                                        {row.meta}
                                                    </p>
                                                </div>
                                            </div>
                                            <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="flex items-center justify-between border-t border-white/10 pt-4 text-[11px] text-slate-300/75">
                            <span>Unified Applicant &amp; Client Workspace</span>
                            <span>Role-Based Access</span>
                        </div>
                    </div>
                </section>
            </div>
        </main>
    );
}
