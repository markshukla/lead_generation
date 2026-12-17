import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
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

export function AuthShell({
    backHref,
    backLabel = 'Back',
    badgeText = 'AI-Powered Recruitment Workspace',
    headlinePrefix = 'Hire faster,',
    headlineAccent = 'lead smarter.',
    description = 'Manage candidates, requisitions, client pipelines, and automated outreach from one unified recruitment workspace.',
    children,
    footer,
}: AuthShellProps) {
    return (
        <main className="min-h-[100dvh] bg-[var(--page)] px-3 py-4 text-[var(--text)] sm:px-6 sm:py-6 lg:px-8">
            <div className="mx-auto grid min-h-[calc(100dvh-32px)] sm:min-h-[calc(100dvh-48px)] max-w-6xl overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-md)] lg:grid-cols-[0.95fr_1.05fr]">
                {/* Left Dark Showcase Aside matching corely LoginAside */}
                <section className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-zinc-950 p-8 text-white lg:p-12">
                    <div
                        className="pointer-events-none absolute inset-0"
                        style={{
                            background:
                                'radial-gradient(circle at 20% 20%, rgba(31, 111, 235, 0.28), transparent 55%), radial-gradient(circle at 80% 85%, rgba(16, 185, 129, 0.2), transparent 50%)',
                        }}
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

                    <div className="relative z-10 flex h-full flex-col justify-between">
                        <div className="flex items-start justify-between">
                            {backHref ? (
                                <Link
                                    href={backHref}
                                    className="inline-flex items-center text-sm font-medium text-white/80 transition-opacity hover:text-white"
                                >
                                    <ArrowLeft className="mr-2 h-4 w-4" />
                                    {backLabel}
                                </Link>
                            ) : (
                                <span />
                            )}
                        </div>

                        <div className="mt-auto flex flex-col">
                            <div className="max-w-lg mb-8">
                                <div className="mb-6 inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md shadow-sm">
                                    <span className="mr-2 flex h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                                    {badgeText}
                                </div>
                                <h1 className="text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
                                    {headlinePrefix}{' '}
                                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-emerald-400">
                                        {headlineAccent}
                                    </span>
                                </h1>
                                <p className="mt-5 text-base leading-relaxed text-zinc-300">{description}</p>
                            </div>

                            <div className="flex items-center pt-4 border-t border-white/10">
                                <AppLogo variant="auth" />
                            </div>
                        </div>
                    </div>
                </section>

                {/* Right Clean Form Panel matching corely LoginPanel */}
                <section className="relative flex flex-col items-center justify-center p-5 pb-6 sm:p-10 sm:pb-12 min-h-full bg-[var(--surface)]">
                    <div className="w-full max-w-md space-y-6">
                        <div className="lg:hidden flex items-center justify-between pb-3 border-b border-[var(--border)]">
                            <AppLogo variant="sidebar" />
                            {backHref && (
                                <Link
                                    href={backHref}
                                    className="inline-flex items-center text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors"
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
            </div>
        </main>
    );
}
