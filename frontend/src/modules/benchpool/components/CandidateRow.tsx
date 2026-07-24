'use client';

import { memo } from 'react';
import { FileText, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { StatusBadge } from '@/modules/benchpool/components/StatusBadge';
import { DocumentOpenButton } from '@/modules/candidates/components/DocumentOpenButton';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import {
    formatDateShort,
    formatRecruiterName,
    getAvatarColor,
    getInitials,
    summarizeList,
} from '@/modules/benchpool/utils/formatters';
import { TextOverflowTooltip } from '@/components/ui/TextOverflowTooltip';
import { cn } from '@/lib/utils';

export const CandidateRow = memo(function CandidateRow({
    candidate,
    selected,
    onSelect,
    onClick,
    onEdit,
    onDelete,
    onResumeUnavailable,
}: {
    candidate: BenchPoolCandidate;
    selected: boolean;
    onSelect: (checked: boolean) => void;
    onClick: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onResumeUnavailable?: (message: string) => void;
}) {
    const color = getAvatarColor(candidate.full_name);
    const initials = getInitials(candidate.full_name);
    const skills = summarizeList(candidate.skills);
    const role = candidate.current_designation || candidate.current_title || '—';
    const exp =
        candidate.years_of_experience != null && candidate.years_of_experience !== ''
            ? `${candidate.years_of_experience} yrs`
            : '—';

    return (
        <tr
            className={cn(
                'group cursor-pointer transition-colors hover:bg-purple-50/40 focus-within:bg-purple-50/40',
                selected && 'bg-purple-50/60',
            )}
            onClick={onClick}
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClick();
                }
            }}
            aria-selected={selected}
        >
            <td className="w-10 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                <input
                    type="checkbox"
                    checked={selected}
                    onChange={(e) => onSelect(e.target.checked)}
                    aria-label={`Select ${candidate.full_name}`}
                    className="h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                />
            </td>
            <td className="min-w-[220px] px-3 py-3">
                <div className="flex items-center gap-3">
                    <div
                        className={cn(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                            color.bg,
                            color.text,
                        )}
                    >
                        {initials}
                    </div>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <TextOverflowTooltip text={candidate.full_name} className="text-sm font-semibold text-gray-900" />
                            <StatusBadge status={candidate.status} />
                        </div>
                        <p className="truncate text-xs text-gray-500">
                            {role}
                            {candidate.current_company ? ` · ${candidate.current_company}` : ''}
                        </p>
                        <p className="truncate text-xs text-gray-400">{candidate.primary_email || '—'}</p>
                    </div>
                </div>
            </td>
            <td className="hidden px-3 py-3 lg:table-cell">
                <TextOverflowTooltip text={role} className="text-sm text-gray-700" />
            </td>
            <td className="hidden px-3 py-3 xl:table-cell">
                <TextOverflowTooltip text={skills.title || skills.text} className="text-sm text-gray-600" />
            </td>
            <td className="hidden px-3 py-3 md:table-cell">
                <span className="text-sm text-gray-600">{exp}</span>
            </td>
            <td className="hidden px-3 py-3 lg:table-cell">
                <TextOverflowTooltip
                    text={candidate.current_location || candidate.preferred_location || '—'}
                    className="text-sm text-gray-600"
                />
            </td>
            <td className="hidden px-3 py-3 xl:table-cell">
                <span className="text-sm text-gray-600">{candidate.notice_period || '—'}</span>
            </td>
            <td className="hidden px-3 py-3 2xl:table-cell">
                <TextOverflowTooltip text={candidate.primary_email || '—'} className="text-sm text-gray-600" />
            </td>
            <td className="hidden px-3 py-3 2xl:table-cell">
                <span className="text-sm text-gray-600">{candidate.phone || '—'}</span>
            </td>
            <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                {candidate.resume ? (
                    <DocumentOpenButton
                        href={candidate.resume}
                        savedHref={candidate.resume}
                        previewFetchHref={benchpoolService.resumeFileUrl(candidate.id)}
                        resourceName="resume"
                        title="Preview resume"
                        onUnavailable={onResumeUnavailable}
                    >
                        <FileText className="h-4 w-4" aria-hidden />
                    </DocumentOpenButton>
                ) : (
                    <span className="text-xs text-gray-300">—</span>
                )}
            </td>
            <td className="hidden px-3 py-3 md:table-cell">
                <TextOverflowTooltip text={formatRecruiterName(candidate.user)} className="text-sm text-gray-600" />
            </td>
            <td className="hidden px-3 py-3 sm:table-cell">
                <span className="text-xs text-gray-500">{formatDateShort(candidate.updated_at)}</span>
            </td>
            <td className="w-12 px-2 py-3" onClick={(e) => e.stopPropagation()}>
                <div className="relative flex justify-end opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                    <div className="flex items-center gap-0.5">
                        <button
                            type="button"
                            onClick={onEdit}
                            aria-label={`Edit ${candidate.full_name}`}
                            className="rounded-md p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-purple-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                        >
                            <Pencil className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                            type="button"
                            onClick={onDelete}
                            aria-label={`Delete ${candidate.full_name}`}
                            className="rounded-md p-1.5 text-gray-500 transition hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                        >
                            <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                            type="button"
                            aria-label="More actions"
                            className="rounded-md p-1.5 text-gray-400"
                            disabled
                            title="Coming Soon"
                        >
                            <MoreHorizontal className="h-4 w-4" aria-hidden />
                        </button>
                    </div>
                </div>
            </td>
        </tr>
    );
});
