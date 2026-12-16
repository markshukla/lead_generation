import { apiClient } from '@/services/apiClient';
import { API_ROUTES } from '@/services/apiRoutes';
import { unwrapApiResponse } from '@/lib/apiUtils';

export const authService = {
    login: async (credentials: Record<string, string>) => {
        const response = await apiClient.post(API_ROUTES.auth.login, credentials);
        return unwrapApiResponse<{
            access: string;
            refresh?: string;
            user?: { companies?: { id: string }[] };
        }>(response.data);
    },

    register: async (data: {
        first_name: string;
        last_name: string;
        email?: string;
        phone?: string;
        password: string;
        confirm_password: string;
        token: string;
        designation?: string;
    }) => {
        const response = await apiClient.post(API_ROUTES.auth.register, data);
        return unwrapApiResponse<{ message: string }>(response.data);
    },

    logout: async () => {
        const refresh = typeof window !== 'undefined' ? localStorage.getItem('refresh_token') : null;
        try {
            if (refresh) {
                await apiClient.post(API_ROUTES.auth.logout, { refresh });
            }
        } catch (error) {
            if (error instanceof Error) {
                console.warn('Remote logout failed before local session cleanup.');
            }
        } finally {
            if (typeof window !== 'undefined') {
                localStorage.removeItem('token');
                localStorage.removeItem('refresh_token');
                localStorage.removeItem('user');
                localStorage.removeItem('company_id');
            }
        }
    },

    googleLogin: async (credential: string) => {
        const response = await apiClient.post(API_ROUTES.auth.googleSSO, {
            access_token: credential,
            platform: 'web',
        });
        return unwrapApiResponse<{
            access: string;
            refresh?: string;
            user?: { companies?: { id: string }[] };
        }>(response.data);
    },

    sendRegistrationEmailOtp: async (email: string) => {
        const response = await apiClient.post(API_ROUTES.auth.otp.email, { email });
        return unwrapApiResponse<{ message: string }>(response.data);
    },

    sendRegistrationPhoneOtp: async (phone: string) => {
        const response = await apiClient.post(API_ROUTES.auth.otp.phone, { phone });
        return unwrapApiResponse<{ message: string }>(response.data);
    },

    resendRegistrationEmailOtp: async (email: string) => {
        const response = await apiClient.post(API_ROUTES.auth.otp.resendEmail, { email });
        return unwrapApiResponse<{ message: string }>(response.data);
    },

    resendRegistrationPhoneOtp: async (phone: string) => {
        const response = await apiClient.post(API_ROUTES.auth.otp.resendPhone, { phone });
        return unwrapApiResponse<{ message: string }>(response.data);
    },

    verifyRegistrationOtp: async (data: { email?: string; phone?: string; otp: string }) => {
        const response = await apiClient.post(API_ROUTES.auth.otp.verify, data);
        return unwrapApiResponse<{ token: string }>(response.data);
    },

    getProfile: async () => {
        const response = await apiClient.get(API_ROUTES.auth.profile);
        return unwrapApiResponse<{
            id: string | number;
            email?: string | null;
            phone?: string | null;
            first_name?: string | null;
            last_name?: string | null;
            designation?: string | null;
            role?: string | null;
            profile_picture?: string | null;
            is_superuser?: boolean;
            companies?: {
                id: string | number;
                name?: string;
                domain?: string | null;
                role?: string | null;
                permissions?: string[];
            }[];
        }>(response.data);
    },

    createSsoHandoff: async () => {
        const response = await apiClient.post(API_ROUTES.auth.ssoHandoff);
        return unwrapApiResponse<{
            code: string;
            redirect_url: string;
            expires_in: number;
        }>(response.data);
    },

    sendPasswordResetOtp: async (data: { email?: string; phone?: string }) => {
        const response = await apiClient.post(API_ROUTES.auth.passwordReset.sendOtp, data);
        return unwrapApiResponse<{ message: string }>(response.data);
    },

    verifyPasswordResetOtp: async (data: { otp: string; email?: string; phone?: string }) => {
        const response = await apiClient.post(API_ROUTES.auth.passwordReset.verifyOtp, data);
        return unwrapApiResponse<{ token?: string; temp_token?: string }>(response.data);
    },

    resetPassword: async (data: { token: string; password: string; confirm_password: string; email?: string; phone?: string }) => {
        const response = await apiClient.post(API_ROUTES.auth.passwordReset.reset, data);
        return unwrapApiResponse<{ message: string }>(response.data);
    }
};
