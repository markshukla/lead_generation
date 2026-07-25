import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';

export function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
}

export const AVATAR_COLORS = [
    { bg: 'bg-[#E0EDFF]', text: 'text-[#1E40AF]' },
    { bg: 'bg-[#D1FAE5]', text: 'text-[#065F46]' },
    { bg: 'bg-[#FCE7F3]', text: 'text-[#9D174D]' },
    { bg: 'bg-[#DCFCE7]', text: 'text-[#166534]' },
    { bg: 'bg-[#F3E8FF]', text: 'text-[#6B21A8]' },
    { bg: 'bg-[#FEF9C3]', text: 'text-[#854D0E]' },
];

export function getAvatarColor(name: string) {
    const idx = (name.charCodeAt(0) + (name.charCodeAt(1) || 0)) % AVATAR_COLORS.length;
    return AVATAR_COLORS[idx];
}

export function formatRecruiterName(user?: BenchPoolCandidate['user']): string {
    if (!user) return 'Unassigned';
    const parts = [user.first_name, user.last_name].filter(Boolean);
    if (parts.length) return parts.join(' ');
    return user.email || 'Unassigned';
}

export function formatDateShort(raw?: string | null): string {
    if (!raw) return '—';
    try {
        return new Date(raw).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        });
    } catch {
        return raw;
    }
}

export function formatDateTime(raw?: string | null): string {
    if (!raw) return '—';
    try {
        return new Date(raw).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
        });
    } catch {
        return raw;
    }
}

export function formatCtc(value?: number | string | null): string {
    if (value == null || value === '') return '—';
    const num = Number(value);
    if (Number.isNaN(num)) return String(value);
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(num);
}

export function summarizeList(items?: string[], maxShow = 2): { text: string; title: string } {
    if (!items?.length) return { text: '—', title: '' };
    const title = items.join(', ');
    if (items.length <= maxShow) return { text: title, title };
    const shown = items.slice(0, maxShow).join(', ');
    return { text: `${shown} +${items.length - maxShow}`, title };
}

export function resumeFilename(url?: string | null): string | null {
    if (!url) return null;
    try {
        const path = url.split('?')[0];
        const name = path.split('/').pop();
        return name || 'Resume';
    } catch {
        return 'Resume';
    }
}

export function formatSource(source?: string | null): string {
    if (!source) return '—';
    return SOURCE_LABELS[source] ?? source;
}

export function formatAdditionalInformation(data?: Record<string, unknown> | null): string {
    if (!data || Object.keys(data).length === 0) return '—';
    if (typeof data.remarks === 'string' && data.remarks.trim()) return data.remarks.trim();
    try {
        return JSON.stringify(data);
    } catch {
        return '—';
    }
}

export const SOURCE_LABELS: Record<string, string> = {
    manual: 'Manual',
    linkedin: 'LinkedIn',
    email: 'Email',
    referral: 'Referral',
    job_portal: 'Job Portal',
    website: 'Website',
    other: 'Other',
};

export const SOURCE_OPTIONS = [
    { value: 'manual', label: 'Manual Entry' },
    { value: 'linkedin', label: 'LinkedIn' },
    { value: 'email', label: 'Email' },
    { value: 'referral', label: 'Referral' },
    { value: 'job_portal', label: 'Job Portal' },
    { value: 'website', label: 'Company Website' },
    { value: 'other', label: 'Other' },
];

export const ORDERING_OPTIONS = [
    { value: '-created_at', label: 'Newest first' },
    { value: 'created_at', label: 'Oldest first' },
    { value: '-updated_at', label: 'Recently updated' },
    { value: 'full_name', label: 'Name A–Z' },
    { value: '-full_name', label: 'Name Z–A' },
    { value: '-years_of_experience', label: 'Experience high–low' },
    { value: 'years_of_experience', label: 'Experience low–high' },
];
