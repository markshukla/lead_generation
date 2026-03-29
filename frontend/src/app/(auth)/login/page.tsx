'use client';

import { useRouter } from 'next/navigation';
import { Target, ShieldCheck, Globe, Users, TrendingUp, Eye, EyeOff, Lock, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import Link from 'next/link';
import { useState } from 'react';
import { GoogleLogin } from '@react-oauth/google';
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

    const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
        const credential = credentialResponse?.credential;
        if (!credential) {
            setError('Google sign-in failed: no credential received.');
            return;
        }
        setIsLoading(true);
        setError('');
        try {
            const data = await authService.googleLogin(credential);
            applyAuthAndRedirect(data);
        } catch (err) {
            setError(getApiError(err) || 'Google sign-in failed.');
        } finally {
            setIsLoading(false);
        }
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
        <div className="flex min-h-screen bg-[#6D28D9] relative overflow-hidden font-sans">
            {/* Main Container */}
            <div className="flex w-full max-w-[1400px] mx-auto px-6 py-12 lg:px-12 lg:py-20 relative z-10">

                {/* Left Column - Marketing Content */}
                <div className="hidden lg:flex flex-col w-1/2 justify-center pr-16 xl:pr-24">
                    {/* Header Logo */}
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

                    {/* Tags */}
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

                    {/* Feature Cards */}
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

                    {/* Stats */}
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

                {/* Right Column - Form Container */}
                <div className="flex flex-col w-full lg:w-1/2 justify-center items-center lg:items-end">
                    <div className="w-full max-w-[460px]">
                        {/* The White Floating Card */}
                        <div className="bg-white rounded-[2rem] p-10 xl:p-12 shadow-2xl relative z-20">
                            <h2 className="text-3xl font-bold text-gray-900 mb-2">Welcome back</h2>
                            <p className="text-gray-500 mb-8 text-sm">Continue your recruitment journey</p>

                            {error && (
                                <div className="mb-6 p-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-100">
                                    {error}
                                </div>
                            )}

                            <form className="space-y-5" onSubmit={handleLogin}>
                                <div>
                                    <label className="block text-xs font-semibold text-gray-700 mb-2">Email Address</label>
                                    <Input
                                        type="email"
                                        placeholder="you@company.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 text-sm"
                                        required
                                    />
                                </div>

                                <div className="relative">
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="block text-xs font-semibold text-gray-700">Password</label>
                                        <Link href="/forgot-password" className="text-xs font-medium text-purple-600 hover:text-purple-700">
                                            Forgot password?
                                        </Link>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showPassword ? "text" : "password"}
                                            placeholder="Enter your password"
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            className="h-12 border-gray-200 rounded-xl focus:border-purple-500 focus:ring-purple-500 bg-white px-4 pr-12 text-sm"
                                            required
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="absolute right-0 top-0 h-12 w-12 flex items-center justify-center text-gray-400 hover:text-gray-600"
                                            title="Toggle password visibility"
                                        >
                                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    </div>
                                </div>

                                <div className="flex items-center mt-2.5 mb-2.5">
                                    <input
                                        id="keep-signed-in"
                                        type="checkbox"
                                        className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-600 bg-white cursor-pointer"
                                    />
                                    <label htmlFor="keep-signed-in" className="ml-2 block text-xs text-gray-600 cursor-pointer select-none">
                                        Keep me signed in
                                    </label>
                                </div>

                                <Button
                                    type="submit"
                                    disabled={isLoading}
                                    className="w-full h-12 rounded-full text-sm font-semibold mt-4 shadow-md shadow-purple-200 transition-all bg-[#6D28D9] hover:bg-[#5b21b6] text-white disabled:opacity-70"
                                    variant="primary"
                                >
                                    {isLoading ? 'Signing in...' : 'Sign in to Dashboard'} {!isLoading && <span className="ml-2">→</span>}
                                </Button>
                            </form>

                            <div className="relative my-7 flex items-center justify-center">
                                <div className="border-t border-gray-100 w-full absolute"></div>
                                <span className="bg-white px-4 text-xs text-gray-400 relative z-10">Or continue with</span>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                {process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ? (
                                    <div className="flex justify-center [&>div]:!rounded-full [&_iframe]:!rounded-full">
                                        <GoogleLogin
                                            onSuccess={handleGoogleSuccess}
                                            onError={() => setError('Google sign-in was cancelled or failed.')}
                                            useOneTap={false}
                                            theme="outline"
                                            size="medium"
                                            shape="pill"
                                            text="continue_with"
                                            width="208"
                                        />
                                    </div>
                                ) : (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="h-11 rounded-full text-xs text-gray-700 font-semibold hover:bg-gray-50 border-gray-200"
                                        disabled
                                        title="Add NEXT_PUBLIC_GOOGLE_CLIENT_ID to .env.local"
                                    >
                                        <svg className="h-4 w-4 mr-2" viewBox="0 0 24 24">
                                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                                        </svg>
                                        Google (not configured)
                                    </Button>
                                )}
                                <Button variant="outline" className="h-11 rounded-full text-xs text-gray-700 font-semibold hover:bg-gray-50 border-gray-200">
                                    <svg className="h-4 w-4 mr-2" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                        <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
                                    </svg>
                                    GitHub
                                </Button>
                            </div>

                            <p className="text-center text-xs text-gray-500 mt-8">
                                Don't have an account? <Link href="/register" className="text-purple-600 font-semibold hover:underline">Sign up for free</Link>
                            </p>
                        </div>

                        {/* Text Below the Card (Matching the figma) */}
                        <div className="mt-6 text-center lg:text-left flex flex-col items-center lg:items-start ml-2 relative z-20 w-full pl-0 lg:pl-[10%]">
                            <div className="flex items-center justify-center lg:justify-start gap-4 text-purple-200 text-xs font-medium mb-3">
                                <span className="flex items-center justify-center gap-1.5"><Lock className="h-3 w-3" /> SSL Secured</span>
                                <span className="opacity-50">•</span>
                                <span className="flex items-center justify-center gap-1.5"><CheckCircle2 className="h-3 w-3" /> GDPR Compliant</span>
                            </div>
                            <p className="text-purple-200 text-[11px] opacity-80 pl-1">
                                By signing in, you agree to our <a href="#" className="underline hover:text-white transition-colors">Terms</a> and <a href="#" className="underline hover:text-white transition-colors">Privacy Policy</a>
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
