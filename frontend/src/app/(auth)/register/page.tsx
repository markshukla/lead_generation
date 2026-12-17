'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff, CheckCircle2, Mail, KeyRound, LockKeyhole, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { AuthShell } from '@/components/auth/AuthShell';
import { authService } from '@/modules/auth/services/authService';
import { getApiError } from '@/lib/apiUtils';

type Step = 'EMAIL' | 'OTP' | 'DETAILS' | 'SUCCESS';

export default function RegisterPage() {
    const router = useRouter();

    const [currentStep, setCurrentStep] = useState<Step>('EMAIL');
    const [email, setEmail] = useState('');
    const [otp, setOtp] = useState('');
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [designation, setDesignation] = useState('');

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const [registrationToken, setRegistrationToken] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [infoMessage, setInfoMessage] = useState('');

    const handleSendOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        try {
            const data = await authService.sendRegistrationEmailOtp(email);
            setCurrentStep('OTP');
            setInfoMessage(data?.message || `We've sent a 6-digit code to ${email}`);
        } catch (err) {
            setError(getApiError(err) || 'Failed to send verification code. Please check your email.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');
        setInfoMessage('');

        try {
            const data = await authService.verifyRegistrationOtp({ email, otp });
            const token = data?.token;
            if (token) {
                setRegistrationToken(token);
                setCurrentStep('DETAILS');
            } else {
                setError('Invalid response from server.');
            }
        } catch (err) {
            setError(getApiError(err) || 'Invalid or expired verification code.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();

        if (password !== confirmPassword) {
            setError('Passwords do not match');
            return;
        }

        setIsLoading(true);
        setError('');

        try {
            await authService.register({
                first_name: firstName,
                last_name: lastName,
                email,
                password,
                confirm_password: confirmPassword,
                token: registrationToken,
                designation: designation || undefined,
            });
            setCurrentStep('SUCCESS');
        } catch (err) {
            setError(getApiError(err) || 'Failed to create account.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleResendOtp = async () => {
        if (!email) return;
        setIsLoading(true);
        setError('');

        try {
            const data = await authService.resendRegistrationEmailOtp(email);
            setInfoMessage(data?.message || `A new code has been sent to ${email}`);
        } catch (err) {
            setError(getApiError(err) || 'Failed to resend verification code.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            backHref="/login"
            backLabel="Back to login"
            badgeText="Create Workspace Account"
            headlinePrefix="Build your"
            headlineAccent="winning team."
            description="Set up your recruitment workspace in seconds with verified email onboarding and role-ready access."
            footer={
                <p className="text-center text-xs text-[var(--text-muted)]">
                    Already have an account?{' '}
                    <Link href="/login" className="font-semibold text-[var(--accent)] hover:underline">
                        Sign in
                    </Link>
                </p>
            }
        >
            {currentStep === 'EMAIL' && (
                <>
                    <div>
                        <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Create your account</h2>
                        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                            Verify your work email to set up your recruitment workspace.
                        </p>
                    </div>

                    {error && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--danger)]">
                            {error}
                        </div>
                    )}

                    <form className="space-y-4" onSubmit={handleSendOtp}>
                        <label className="block">
                            <span className="mb-2 block text-sm font-semibold text-[var(--text)]">Work Email</span>
                            <div className="relative">
                                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                                <input
                                    type="email"
                                    placeholder="you@company.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="ui-focus h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pl-10 pr-3 text-sm text-[var(--text)] placeholder:text-[var(--text-subtle)]"
                                    required
                                />
                            </div>
                        </label>

                        <Button type="submit" disabled={isLoading || !email} className="w-full h-10 text-sm" variant="primary">
                            {isLoading ? 'Sending code...' : 'Continue'}
                        </Button>
                    </form>
                </>
            )}

            {currentStep === 'OTP' && (
                <>
                    <div>
                        <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Verify your email</h2>
                        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                            We&apos;ve sent a verification code to{' '}
                            <span className="font-semibold text-[var(--text-strong)]">{email}</span>
                        </p>
                    </div>

                    {infoMessage && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--success-soft)] bg-[var(--success-soft)] px-3 py-2.5 text-xs font-medium text-[var(--success)] flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{infoMessage}</span>
                        </div>
                    )}

                    {error && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--danger)]">
                            {error}
                        </div>
                    )}

                    <form className="space-y-4" onSubmit={handleVerifyOtp}>
                        <label className="block">
                            <span className="mb-2 block text-sm font-semibold text-[var(--text)]">6-Digit Code</span>
                            <div className="relative">
                                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                                <input
                                    type="text"
                                    placeholder="123456"
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value)}
                                    className="ui-focus h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pl-10 pr-3 text-sm tracking-[0.28em] font-mono text-[var(--text)]"
                                    maxLength={6}
                                    required
                                />
                            </div>
                        </label>

                        <Button type="submit" disabled={isLoading || otp.length !== 6} className="w-full h-10 text-sm" variant="primary">
                            {isLoading ? 'Verifying...' : 'Verify email'}
                        </Button>
                    </form>

                    <p className="text-center text-xs text-[var(--text-muted)]">
                        Didn&apos;t receive the email?{' '}
                        <button
                            onClick={handleResendOtp}
                            disabled={isLoading}
                            className="font-semibold text-[var(--accent)] hover:underline disabled:opacity-50"
                            type="button"
                        >
                            Click to resend
                        </button>
                    </p>
                </>
            )}

            {currentStep === 'DETAILS' && (
                <>
                    <div>
                        <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Finish setting up</h2>
                        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                            Tell us a bit more about you so we can personalize your workspace.
                        </p>
                    </div>

                    {error && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--danger)]">
                            {error}
                        </div>
                    )}

                    <form className="space-y-4" onSubmit={handleRegister}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Input
                                label="First Name"
                                type="text"
                                placeholder="Jane"
                                value={firstName}
                                onChange={(e) => setFirstName(e.target.value)}
                                required
                            />
                            <Input
                                label="Last Name"
                                type="text"
                                placeholder="Doe"
                                value={lastName}
                                onChange={(e) => setLastName(e.target.value)}
                                required
                            />
                        </div>

                        <Input
                            label="Designation (optional)"
                            type="text"
                            placeholder="Talent Acquisition Lead"
                            value={designation}
                            onChange={(e) => setDesignation(e.target.value)}
                        />

                        <div>
                            <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">Password</label>
                            <div className="relative">
                                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    placeholder="Must be at least 8 characters"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="ui-focus h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pl-10 pr-10 text-sm text-[var(--text)]"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] hover:text-[var(--text)]"
                                >
                                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">Confirm Password</label>
                            <div className="relative">
                                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                                <input
                                    type={showConfirmPassword ? 'text' : 'password'}
                                    placeholder="Confirm your password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    className="ui-focus h-10 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pl-10 pr-10 text-sm text-[var(--text)]"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] hover:text-[var(--text)]"
                                >
                                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                            </div>
                        </div>

                        <Button
                            type="submit"
                            disabled={isLoading || !firstName || !lastName || !password || !confirmPassword}
                            className="w-full h-10 text-sm"
                            variant="primary"
                        >
                            <UserPlus className="mr-2 h-4 w-4" />
                            {isLoading ? 'Creating account...' : 'Create account'}
                        </Button>
                    </form>
                </>
            )}

            {currentStep === 'SUCCESS' && (
                <div className="text-center py-4 space-y-4">
                    <div className="mx-auto w-14 h-14 bg-[var(--success-soft)] rounded-full flex items-center justify-center">
                        <CheckCircle2 className="w-7 h-7 text-[var(--success)]" />
                    </div>
                    <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Account created!</h2>
                    <p className="text-sm text-[var(--text-muted)]">
                        Your account has been created successfully. You can now sign in to your dashboard.
                    </p>
                    <Button onClick={() => router.push('/login')} className="w-full h-10 text-sm" variant="primary">
                        Go to login
                    </Button>
                </div>
            )}
        </AuthShell>
    );
}
