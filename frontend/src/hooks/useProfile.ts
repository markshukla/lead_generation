import { useState, useEffect } from 'react';
import { authService } from '@/modules/auth/services/authService';

export interface UserProfile {
    first_name?: string | null;
    last_name?: string | null;
    designation?: string | null;
    email?: string | null;
    profile_picture?: string | null;
    role?: string | null;
    companies?: { id: string | number }[];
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
                setProfile(JSON.parse(cachedUser));
            } catch (e) {
                // Ignore parse error
            }
        }

        const fetchProfile = async () => {
            try {
                const data = await authService.getProfile();
                setProfile(data);
                localStorage.setItem('user', JSON.stringify(data));
                if (data?.companies?.length && !localStorage.getItem('company_id')) {
                    localStorage.setItem('company_id', String(data.companies[0].id));
                }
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
