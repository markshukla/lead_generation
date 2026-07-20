import { statusConfigForApiValue } from '@/modules/candidates/candidateStatus';

/** Report-only label overrides for legacy or alternate API values. */
const REPORT_STATUS_LABEL_OVERRIDES: Record<string, string> = {
    offer_released: 'Offer Released',
    joining: 'Joined',
    joined: 'Joined',
};

const STATUS_CHIP_CLASS_BY_KEY: Record<string, string> = {
    new: 'shortlist-report-status-chip--new',
    contacted: 'shortlist-report-status-chip--contacted',
    responded: 'shortlist-report-status-chip--contacted',
    screening: 'shortlist-report-status-chip--screening',
    submitted: 'shortlist-report-status-chip--screening',
    shortlisted: 'shortlist-report-status-chip--shortlisted',
    coding_test: 'shortlist-report-status-chip--coding',
    interview_l1: 'shortlist-report-status-chip--interview',
    interview_l2: 'shortlist-report-status-chip--interview',
    interviewing: 'shortlist-report-status-chip--interview',
    offer: 'shortlist-report-status-chip--offer',
    hired: 'shortlist-report-status-chip--hired',
    rejected: 'shortlist-report-status-chip--rejected',
    archived: 'shortlist-report-status-chip--default',
};

function normalizeStatusKey(status: string): string {
    return status.trim().toLowerCase().replace(/\s+/g, '_');
}

function humanizeStatusLabel(value: string): string {
    return value
        .split('_')
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join(' ');
}

export function formatReportStatusLabel(status: string): string {
    const key = normalizeStatusKey(status);
    if (REPORT_STATUS_LABEL_OVERRIDES[key]) {
        return REPORT_STATUS_LABEL_OVERRIDES[key];
    }

    const config = statusConfigForApiValue(key);
    if (config.label && config.label.toLowerCase() !== key) {
        return config.label;
    }

    if (key.includes('_')) {
        return humanizeStatusLabel(key);
    }

    return status.trim() || 'New';
}

export function getStatusChipClassName(status: string): string {
    const key = normalizeStatusKey(status);
    const modifier = STATUS_CHIP_CLASS_BY_KEY[key] ?? 'shortlist-report-status-chip--default';
    return `shortlist-report-status-chip ${modifier}`;
}

export function getStatusChipDisplay(status: string): { className: string; label: string } {
    return {
        className: getStatusChipClassName(status),
        label: formatReportStatusLabel(status),
    };
}
