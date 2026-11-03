/**
 * Pipeline status: single source for labels, API values, and badge styling.
 * Keep in sync with backend CandidateStatus choices.
 */
export const CANDIDATE_STATUS_CONFIG: Record<
    string,
    { label: string; dot: string; bg: string; text: string }
> = {
    new: { label: 'New', dot: 'bg-slate-400', bg: 'bg-slate-100', text: 'text-slate-600' },
    contacted: { label: 'Contacted', dot: 'bg-sky-500', bg: 'bg-sky-100', text: 'text-sky-700' },
    responded: { label: 'Responded', dot: 'bg-teal-500', bg: 'bg-teal-100', text: 'text-teal-700' },
    screening: { label: 'Screening', dot: 'bg-amber-500', bg: 'bg-amber-100', text: 'text-amber-700' },
    submitted: { label: 'Submitted', dot: 'bg-blue-500', bg: 'bg-blue-100', text: 'text-blue-700' },
    shortlisted: { label: 'Shortlisted', dot: 'bg-violet-500', bg: 'bg-violet-100', text: 'text-violet-700' },
    coding_test: { label: 'Coding test', dot: 'bg-cyan-500', bg: 'bg-cyan-100', text: 'text-cyan-700' },
    interview_l1: { label: 'Interview L1', dot: 'bg-purple-600', bg: 'bg-purple-100', text: 'text-purple-700' },
    interview_l2: { label: 'Interview L2', dot: 'bg-purple-700', bg: 'bg-purple-100', text: 'text-purple-800' },
    /** @deprecated legacy value — migrated to interview_l1 */
    interviewing: { label: 'Interview L1', dot: 'bg-purple-600', bg: 'bg-purple-100', text: 'text-purple-700' },
    offer: { label: 'Offer', dot: 'bg-green-500', bg: 'bg-green-100', text: 'text-green-700' },
    hired: { label: 'Hired', dot: 'bg-emerald-600', bg: 'bg-emerald-100', text: 'text-emerald-700' },
    rejected: { label: 'Rejected', dot: 'bg-red-500', bg: 'bg-red-100', text: 'text-red-600' },
    others: { label: 'Others', dot: 'bg-orange-500', bg: 'bg-orange-100', text: 'text-orange-700' },
    on_hold: { label: 'On Hold', dot: 'bg-yellow-600', bg: 'bg-yellow-100', text: 'text-yellow-800' },
    archived: { label: 'Archived', dot: 'bg-stone-400', bg: 'bg-stone-100', text: 'text-stone-500' },
};

export const CANDIDATE_STATUS_OPTIONS = [
    { value: 'new', label: 'New' },
    { value: 'contacted', label: 'Contacted' },
    { value: 'responded', label: 'Responded' },
    { value: 'screening', label: 'Screening' },
    { value: 'submitted', label: 'Submitted to Client' },
    { value: 'shortlisted', label: 'Shortlisted' },
    { value: 'coding_test', label: 'Coding test' },
    { value: 'interview_l1', label: 'Interview L1' },
    { value: 'interview_l2', label: 'Interview L2' },
    { value: 'offer', label: 'Offer' },
    { value: 'hired', label: 'Hired' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'others', label: 'Others' },
    { value: 'on_hold', label: 'On Hold' },
    { value: 'archived', label: 'Archived' },
] as const;

export type CandidateStatusOptionValue = (typeof CANDIDATE_STATUS_OPTIONS)[number]['value'];

export function statusConfigForApiValue(status: string) {
    const key = (status || '').toLowerCase();
    return (
        CANDIDATE_STATUS_CONFIG[key] ?? {
            label: status || 'Unknown',
            dot: 'bg-gray-400',
            bg: 'bg-gray-100',
            text: 'text-gray-600',
        }
    );
}
