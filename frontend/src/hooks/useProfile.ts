import { useState, useEffect } from 'react';
import { authService } from '@/modules/auth/services/authService';
import { syncActiveCompanyId } from '@/lib/companyContext';

export interface UserProfile {
    id?: string | number;
    first_name?: string | null;
    last_name?: string | null;
    designation?: string | null;
    email?: string | null;
    profile_picture?: string | null;
    role?: string | null;
    is_superuser?: boolean;
    companies?: {
        id: string | number;
        name?: string;
        domain?: string | null;
        role?: string | null;
        permissions?: string[];
    }[];
}

export function useProfile() {
    const [profile, setProfile] = useState<UserProfile | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<Error | null>(null);

    useEffect(() => {
        // Try to load cached user from localStorage first for immediate display
        const cachedUser = localStorage.getItem('user');
        if (cachedUser) {
            try {
                const parsed = JSON.parse(cachedUser);
                setProfile(parsed);
                syncActiveCompanyId(parsed?.companies);
            } catch (e) {
                // Ignore parse error
            }
        }

        const fetchProfile = async () => {
            try {
                const data = await authService.getProfile();
                setProfile(data);
                localStorage.setItem('user', JSON.stringify(data));
                syncActiveCompanyId(data?.companies);
            } catch (err) {
                console.error("Failed to fetch profile:", err);
                setError(err as Error);
            } finally {
                setLoading(false);
            }
        };

        fetchProfile();
    }, []);

    // Derived values with fallbacks
    const firstName = profile?.first_name || '';
    const lastName = profile?.last_name || '';
    const email = profile?.email || 'user@company.com';
    
    // Create initials based on available names
    let initials = 'U';
    if (firstName && lastName) {
        initials = `${firstName[0]}${lastName[0]}`;
    } else if (firstName) {
        initials = firstName.substring(0, 2);
    } else if (lastName) {
        initials = lastName.substring(0, 2);
    } else if (profile?.email) {
        initials = profile.email.substring(0, 2);
    }

    const name = `${firstName} ${lastName}`.trim() || (profile?.email ? profile.email.split('@')[0] : 'User');
    const role = profile?.role || profile?.designation || 'Staff';
    const profile_picture = profile?.profile_picture || null;

    return {
        profile,
        loading,
        error,
        initials: initials.toUpperCase(),
        name,
        role,
        email,
        profile_picture,
    };
}
