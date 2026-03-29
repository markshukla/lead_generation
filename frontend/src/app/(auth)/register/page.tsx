'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Target, ShieldCheck, Globe, Users, TrendingUp, Eye, EyeOff, Lock, CheckCircle2, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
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
        <div className="flex min-h-screen bg-[#6D28D9] relative overflow-hidden font-sans">
            <div className="flex w-full max-w-[1400px] mx-auto px-6 py-12 lg:px-12 lg:py-20 relative z-10">
                <div className="hidden lg:flex flex-col w-1/2 justify-center pr-16 xl:pr-24">
                    <div className="flex items-center gap-3 mb-16">
                        <div className="bg-white/20 p-2.5 rounded-xl backdrop-blur-md">
                            <Target className="h-7 w-7 text-white" />
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold tracking-tight text-white leading-tight">Lead Management</h2>
                            <p className="text-purple-200 text-sm font-medium">AI-Powered Recruitment</p>
                        </div>
                    </div>

                    <h1 className="text-5xl xl:text-6xl font-bold tracking-tight text-white mb-6 leading-[1.1]">
                        Transform Your<br />Hiring Process
                    </h1>
                    <p className="text-lg xl:text-xl text-purple-100 mb-8 max-w-lg leading-relaxed">
                        Join 10,000+ recruiters who are revolutionizing talent acquisition with intelligent automation and seamless workflows.
                    </p>

                    <div className="flex flex-wrap gap-3 mb-12">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-white text-sm font-medium backdrop-blur-md">
                            <span className="text-yellow-400">★</span> 4.9/5 Rating
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-white text-sm font-medium backdrop-blur-md">
                            <ShieldCheck className="h-4 w-4 text-purple-300" /> SOC 2 Certified
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-white text-sm font-medium backdrop-blur-md">
                            <Globe className="h-4 w-4 text-purple-300" /> 150+ Countries
                        </span>
                    </div>

                    <div className="space-y-4 mb-16 max-w-xl">
                        <div className="flex items-start gap-4 p-5 rounded-2xl bg-white/10 border border-white/10 backdrop-blur-md">
                            <div className="bg-blue-500/20 p-3 rounded-xl">
                                <Users className="h-6 w-6 text-blue-300" />
                            </div>
                            <div>
                                <h3 className="text-white font-semibold text-lg mb-1">Unified Workspace</h3>
                                <p className="text-purple-200 text-sm leading-relaxed">Manage candidates, leads, and freelancers in one powerful dashboard</p>
                            </div>
                        </div>

                        <div className="flex items-start gap-4 p-5 rounded-2xl bg-white/10 border border-white/10 backdrop-blur-md">
                            <div className="bg-purple-500/20 p-3 rounded-xl">
                                <TrendingUp className="h-6 w-6 text-purple-200" />
                            </div>
                            <div>
                                <h3 className="text-white font-semibold text-lg mb-1">AI-Powered Insights</h3>
                                <p className="text-purple-200 text-sm leading-relaxed">Get real-time analytics and predictive insights to optimize hiring</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-x-12 mt-auto">
                        <div>
                            <p className="text-4xl font-bold text-white mb-1">10K+</p>
                            <p className="text-purple-200 text-sm font-medium uppercase tracking-wider">Active Users</p>
                        </div>
                        <div>
                            <p className="text-4xl font-bold text-white mb-1">50K+</p>
                            <p className="text-purple-200 text-sm font-medium uppercase tracking-wider">Placements</p>
                        </div>
                        <div>
                            <p className="text-4xl font-bold text-white mb-1">99.9%</p>
                            <p className="text-purple-200 text-sm font-medium uppercase tracking-wider">Uptime</p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-col w-full lg:w-1/2 justify-center items-center lg:items-end">
                    <div className="w-full max-w-[460px]">
                        <Link href="/login" className="inline-flex items-center text-white/80 hover:text-white mb-6 transition-colors text-sm font-medium">
                            <ArrowLeft className="w-4 h-4 mr-2" />
                            Back to login
                        </Link>

                        <div className="bg-white rounded-[2rem] p-10 xl:p-12 shadow-2xl relative z-20 transition-all duration-300">
                            {currentStep === 'EMAIL' && (
                                <>
                                    <h2 className="text-3xl font-bold text-gray-900 mb-2">Create your account</h2>
                                    <p className="text-gray-500 mb-8 text-sm leading-relaxed">
                                        Start your recruitment journey by creating a free account. We&apos;ll verify your email to keep your workspace secure.
                                    </p>

                                    {error && (
                                        <div className="mb-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">
                                            {error}
                                        </div>
                                    )}

                                    <form className="space-y-5" onSubmit={handleSendOtp}>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-700 mb-2">Work Email</label>
                                            <Input
                                                type="email"
                                                placeholder="you@company.com"
                                                value={email}
                                                onChange={(e) => setEmail(e.target.value)}
                                                className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 text-sm"
                                                required
                                            />
                                        </div>

                                        <Button
                                            type="submit"
                                            disabled={isLoading || !email}
                                            className="w-full h-12 rounded-full text-sm font-semibold mt-4 shadow-md shadow-purple-200 transition-all bg-[#6D28D9] hover:bg-[#5b21b6] text-white disabled:opacity-70"
                                            variant="primary"
                                        >
                                            {isLoading ? 'Sending code...' : 'Continue'} {!isLoading && <span className="ml-2">→</span>}
                                        </Button>
                                    </form>
                                </>
                            )}

                            {currentStep === 'OTP' && (
                                <>
                                    <h2 className="text-3xl font-bold text-gray-900 mb-2">Verify your email</h2>
                                    <p className="text-gray-500 mb-6 text-sm leading-relaxed">
                                        We&apos;ve sent a verification code to <span className="font-semibold text-gray-800">{email}</span>
                                    </p>

                                    {infoMessage && (
                                        <div className="mb-6 p-3 bg-green-50 text-green-700 text-sm rounded-lg border border-green-100 flex items-center">
                                            <CheckCircle2 className="w-4 h-4 mr-2" />
                                            {infoMessage}
                                        </div>
                                    )}

                                    {error && (
                                        <div className="mb-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">
                                            {error}
                                        </div>
                                    )}

                                    <form className="space-y-5" onSubmit={handleVerifyOtp}>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-700 mb-2">6-Digit Code</label>
                                            <Input
                                                type="text"
                                                placeholder="Enter verification code"
                                                value={otp}
                                                onChange={(e) => setOtp(e.target.value)}
                                                className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 text-sm text-center tracking-widest font-mono text-lg"
                                                maxLength={6}
                                                required
                                            />
                                        </div>

                                        <Button
                                            type="submit"
                                            disabled={isLoading || otp.length !== 6}
                                            className="w-full h-12 rounded-full text-sm font-semibold mt-4 shadow-md shadow-purple-200 transition-all bg-[#6D28D9] hover:bg-[#5b21b6] text-white disabled:opacity-70"
                                            variant="primary"
                                        >
                                            {isLoading ? 'Verifying...' : 'Verify email'} {!isLoading && <span className="ml-2">→</span>}
                                        </Button>
                                    </form>

                                    <div className="mt-8 text-center text-sm">
                                        <p className="text-gray-500">
                                            Didn&apos;t receive the email?{' '}
                                            <button
                                                onClick={handleResendOtp}
                                                disabled={isLoading}
                                                className="text-purple-600 font-semibold hover:underline disabled:opacity-50"
                                                type="button"
                                            >
                                                Click to resend
                                            </button>
                                        </p>
                                    </div>
                                </>
                            )}

                            {currentStep === 'DETAILS' && (
                                <>
                                    <h2 className="text-3xl font-bold text-gray-900 mb-2">Finish setting up</h2>
                                    <p className="text-gray-500 mb-8 text-sm leading-relaxed">
                                        Tell us a bit more about you so we can personalize your dashboard.
                                    </p>

                                    {error && (
                                        <div className="mb-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">
                                            {error}
                                        </div>
                                    )}

                                    <form className="space-y-5" onSubmit={handleRegister}>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-700 mb-2">First Name</label>
                                                <Input
                                                    type="text"
                                                    placeholder="Jane"
                                                    value={firstName}
                                                    onChange={(e) => setFirstName(e.target.value)}
                                                    className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 text-sm"
                                                    required
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-700 mb-2">Last Name</label>
                                                <Input
                                                    type="text"
                                                    placeholder="Doe"
                                                    value={lastName}
                                                    onChange={(e) => setLastName(e.target.value)}
                                                    className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 text-sm"
                                                    required
                                                />
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-semibold text-gray-700 mb-2">Designation (optional)</label>
                                            <Input
                                                type="text"
                                                placeholder="Talent Acquisition Lead"
                                                value={designation}
                                                onChange={(e) => setDesignation(e.target.value)}
                                                className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 text-sm"
                                            />
                                        </div>

                                        <div className="relative">
                                            <label className="block text-xs font-semibold text-gray-700 mb-2">Password</label>
                                            <div className="relative">
                                                <Input
                                                    type={showPassword ? 'text' : 'password'}
                                                    placeholder="Must be at least 8 characters"
                                                    value={password}
                                                    onChange={(e) => setPassword(e.target.value)}
                                                    className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 pr-12 text-sm"
                                                    required
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPassword(!showPassword)}
                                                    className="absolute right-0 top-0 h-12 w-12 flex items-center justify-center text-gray-400 hover:text-gray-600"
                                                >
                                                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                                </button>
                                            </div>
                                        </div>

                                        <div className="relative">
                                            <label className="block text-xs font-semibold text-gray-700 mb-2">Confirm Password</label>
                                            <div className="relative">
                                                <Input
                                                    type={showConfirmPassword ? 'text' : 'password'}
                                                    placeholder="Confirm your password"
                                                    value={confirmPassword}
                                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                                    className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 pr-12 text-sm"
                                                    required
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                                    className="absolute right-0 top-0 h-12 w-12 flex items-center justify-center text-gray-400 hover:text-gray-600"
                                                >
                                                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                                </button>
                                            </div>
                                        </div>

                                        <Button
                                            type="submit"
                                            disabled={isLoading || !firstName || !lastName || !password || !confirmPassword}
                                            className="w-full h-12 rounded-full text-sm font-semibold mt-4 shadow-md shadow-purple-200 transition-all bg-[#6D28D9] hover:bg-[#5b21b6] text-white disabled:opacity-70"
                                            variant="primary"
                                        >
                                            {isLoading ? 'Creating account...' : 'Create account'} {!isLoading && <span className="ml-2">→</span>}
                                        </Button>
                                    </form>
                                </>
                            )}

                            {currentStep === 'SUCCESS' && (
                                <div className="text-center py-6">
                                    <div className="mx-auto w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-6">
                                        <CheckCircle2 className="w-8 h-8 text-green-600" />
                                    </div>
                                    <h2 className="text-3xl font-bold text-gray-900 mb-4">Account created!</h2>
                                    <p className="text-gray-500 mb-8 text-sm leading-relaxed">
                                        Your account has been created successfully. You can now sign in to your dashboard.
                                    </p>
                                    <Button
                                        onClick={() => router.push('/login')}
                                        className="w-full h-12 rounded-full text-sm font-semibold mt-4 shadow-md shadow-purple-200 transition-all bg-[#6D28D9] hover:bg-[#5b21b6] text-white"
                                        variant="primary"
                                    >
                                        Go to login
                                    </Button>
                                </div>
                            )}
                        </div>

                        <div className="mt-6 text-center lg:text-left flex flex-col items-center lg:items-start ml-2 relative z-20 w-full pl-0 lg:pl-[10%]">
                            <div className="flex items-center justify-center lg:justify-start gap-4 text-purple-200 text-xs font-medium mb-3">
                                <span className="flex items-center justify-center gap-1.5"><Lock className="h-3 w-3" /> SSL Secured</span>
                                <span className="opacity-50">•</span>
                                <span className="flex items-center justify-center gap-1.5"><CheckCircle2 className="h-3 w-3" /> GDPR Compliant</span>
                            </div>
                            <p className="text-purple-200 text-[11px] opacity-80 pl-1">
                                By creating an account, you agree to our <a href="#" className="underline hover:text-white transition-colors">Terms</a> and <a href="#" className="underline hover:text-white transition-colors">Privacy Policy</a>.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

