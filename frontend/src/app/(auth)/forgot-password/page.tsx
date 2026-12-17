'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff, CheckCircle2, Mail, KeyRound, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AuthShell } from '@/components/auth/AuthShell';
import { authService } from '@/modules/auth/services/authService';
import { getApiError } from '@/lib/apiUtils';

type Step = 'EMAIL' | 'OTP' | 'RESET' | 'SUCCESS';

export default function ForgotPasswordPage() {
    const router = useRouter();
    const [currentStep, setCurrentStep] = useState<Step>('EMAIL');
    const [email, setEmail] = useState('');
    const [otp, setOtp] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [token, setToken] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');

    const handleSendOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        try {
            const data = await authService.sendPasswordResetOtp({ email });
            setCurrentStep('OTP');
            setSuccessMessage(data?.message || `We've sent a 6-digit code to ${email}`);
        } catch (err) {
            setError(getApiError(err) || 'Failed to send OTP. Please check your email.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');
        setSuccessMessage('');

        try {
            const data = await authService.verifyPasswordResetOtp({ email, otp });
            const tokenVal = data?.temp_token ?? data?.token;
            if (tokenVal) {
                setToken(tokenVal);
                setCurrentStep('RESET');
            } else {
                setError('Invalid response from server.');
            }
        } catch (err) {
            setError(getApiError(err) || 'Invalid or expired OTP.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleResetPassword = async (e: React.FormEvent) => {
        e.preventDefault();

        if (password !== confirmPassword) {
            setError('Passwords do not match');
            return;
        }

        setIsLoading(true);
        setError('');

        try {
            await authService.resetPassword({
                token,
                password,
                confirm_password: confirmPassword,
                email,
            });
            setCurrentStep('SUCCESS');
        } catch (err) {
            setError(getApiError(err) || 'Failed to reset password.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthShell
            backHref="/login"
            backLabel="Back to login"
            badgeText="Account Recovery"
            headlinePrefix="Secure"
            headlineAccent="workspace access."
            description="Reset your password with email verification and get right back to your candidates and requisitions."
            footer={
                <p className="text-center text-xs text-[var(--text-muted)]">
                    Remember your password?{' '}
                    <Link href="/login" className="font-semibold text-[var(--accent)] hover:underline">
                        Back to sign in
                    </Link>
                </p>
            }
        >
            {currentStep === 'EMAIL' && (
                <>
                    <div>
                        <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Forgot Password?</h2>
                        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                            Enter your email address and we&apos;ll send a verification code to reset your password.
                        </p>
                    </div>

                    {error && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--danger)]">
                            {error}
                        </div>
                    )}

                    <form className="space-y-4" onSubmit={handleSendOtp}>
                        <label className="block">
                            <span className="mb-2 block text-sm font-semibold text-[var(--text)]">Email Address</span>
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
                            {isLoading ? 'Sending...' : 'Send Reset Code'}
                        </Button>
                    </form>
                </>
            )}

            {currentStep === 'OTP' && (
                <>
                    <div>
                        <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Check your email</h2>
                        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                            We sent a verification code to <span className="font-semibold text-[var(--text-strong)]">{email}</span>
                        </p>
                    </div>

                    {successMessage && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--success-soft)] bg-[var(--success-soft)] px-3 py-2.5 text-xs font-medium text-[var(--success)] flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{successMessage}</span>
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
                            {isLoading ? 'Verifying...' : 'Verify Code'}
                        </Button>
                    </form>

                    <p className="text-center text-xs text-[var(--text-muted)]">
                        Didn&apos;t receive the email?{' '}
                        <button
                            onClick={handleSendOtp}
                            disabled={isLoading}
                            className="font-semibold text-[var(--accent)] hover:underline disabled:opacity-50"
                            type="button"
                        >
                            Click to resend
                        </button>
                    </p>
                </>
            )}

            {currentStep === 'RESET' && (
                <>
                    <div>
                        <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Set new password</h2>
                        <p className="mt-2 text-sm leading-6 text-[var(--text-muted)]">
                            Your new password must be different from previously used passwords.
                        </p>
                    </div>

                    {error && (
                        <div className="rounded-[var(--radius-sm)] border border-[var(--danger-soft)] bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-medium text-[var(--danger)]">
                            {error}
                        </div>
                    )}

                    <form className="space-y-4" onSubmit={handleResetPassword}>
                        <div>
                            <label className="block text-xs font-semibold text-[var(--text)] mb-1.5">New Password</label>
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
                                    placeholder="Confirm your new password"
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
                            disabled={isLoading || !password || !confirmPassword}
                            className="w-full h-10 text-sm"
                            variant="primary"
                        >
                            {isLoading ? 'Resetting...' : 'Reset Password'}
                        </Button>
                    </form>
                </>
            )}

            {currentStep === 'SUCCESS' && (
                <div className="text-center py-4 space-y-4">
                    <div className="mx-auto w-14 h-14 bg-[var(--success-soft)] rounded-full flex items-center justify-center">
                        <CheckCircle2 className="w-7 h-7 text-[var(--success)]" />
                    </div>
                    <h2 className="text-2xl font-semibold text-[var(--text-strong)]">Password Reset!</h2>
                    <p className="text-sm text-[var(--text-muted)]">
                        Your password has been successfully reset. You can now use your new password to sign in.
                    </p>
                    <Button onClick={() => router.push('/login')} className="w-full h-10 text-sm" variant="primary">
                        Back to log in
                    </Button>
                </div>
            )}
        </AuthShell>
    );
}
