'use client';

import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LockKeyhole, LogIn, Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AuthShell } from '@/components/auth/AuthShell';
import Link from 'next/link';
import { useState } from 'react';
import { authService } from '@/modules/auth/services/authService';
import { getApiError } from '@/lib/apiUtils';

type AuthPayload = {
    access?: string;
    refresh?: string;
    user?: {
        companies?: { id: string }[];
    };
};

export default function LoginPage() {
    const router = useRouter();
    const [showPassword, setShowPassword] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');

    const applyAuthAndRedirect = (data: AuthPayload) => {
        if (!data?.access) {
            setError('Invalid login response format');
            return;
        }

        const { access, refresh, user } = data;
        localStorage.setItem('token', access);
        if (refresh) localStorage.setItem('refresh_token', refresh);
        if (user) {
            localStorage.setItem('user', JSON.stringify(user));
            const companies = user.companies;
            if (Array.isArray(companies) && companies.length > 0) {
                localStorage.setItem('company_id', String(companies[0].id));
            }
        }
        router.push('/dashboard');
    };

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        try {
            const data = await authService.login({ email, password });
            applyAuthAndRedirect(data);
        } catch (err) {
            setError(getApiError(err) || 'Failed to login. Please check your credentials.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            badgeText="Recruitment Workspace"
            headlinePrefix="Transform your"
            headlineAccent="hiring flow."
            description="Every candidate touchpoint builds momentum. Track pipelines, coordinate interviews, and close roles faster in one clean workspace."
            footer={
                <p className="text-center text-xs text-[var(--text-muted)]">
                    Don&apos;t have an account?{' '}
                    <Link href="/register" className="font-semibold text-[var(--accent)] hover:underline">
                        Create account
                    </Link>
                </p>
            }
        >
            <div>
                <h2 className="text-2xl font-semibold tracking-normal text-[var(--text-strong)]">
                    Sign in to workspace
                </h2>
                <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                    Enter your email and password to access your recruitment dashboard.
                </p>
            </div>

            {error && (
                <div className="rounded-[var(--radius-sm)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--danger)]">
                    {error}
                </div>
            )}

            <form className="space-y-4" onSubmit={handleLogin}>
                <label className="block">
                    <span className="mb-2 block text-sm font-semibold text-[var(--text)]">Email</span>
                    <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                        <input
                            type="email"
                            placeholder="you@company.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            autoComplete="username"
                            disabled={isLoading}
                            className="ui-focus h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pl-10 pr-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] disabled:opacity-70"
                            required
                        />
                    </div>
                </label>

                <div className="block">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-semibold text-[var(--text)]">Password</span>
                        <Link href="/forgot-password" className="text-xs font-semibold text-[var(--accent)] hover:underline">
                            Forgot password?
                        </Link>
                    </div>
                    <div className="relative">
                        <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                        <input
                            type={showPassword ? 'text' : 'password'}
                            placeholder="Enter password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete="current-password"
                            disabled={isLoading}
                            className="ui-focus h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pl-10 pr-10 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)] disabled:opacity-70"
                            required
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] hover:text-[var(--text)]"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                    </div>
                </div>

                <div className="flex items-center">
                    <input
                        id="keep-signed-in"
                        type="checkbox"
                        className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)] cursor-pointer"
                    />
                    <label
                        htmlFor="keep-signed-in"
                        className="ml-2 block text-xs text-[var(--text-muted)] cursor-pointer select-none"
                    >
                        Keep me signed in
                    </label>
                </div>

                <Button type="submit" disabled={isLoading} className="w-full h-10 text-sm" variant="primary">
                    <LogIn className="mr-2 h-4 w-4" />
                    {isLoading ? 'Signing in...' : 'Sign in to Dashboard'}
                </Button>
            </form>
        </AuthShell>
    );
}
